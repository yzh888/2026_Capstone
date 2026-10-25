'use strict';
const {activeCategoryPathSql}=require('../../utils/active-category-sql');
// Opt-in Backend composition only. Default app startup never creates this seam.
const {createPricingIntegration,CONTRACT_VERSION}=require('./pricing-runtime-integration');
const {createToolEventRepository}=require('../repositories/tool-event.repository');
const {createCatalogRepository}=require('../repositories/catalog.repository');
const {createDeclaredSource}=require('../../pricing/declared-source-v3');
const {configurationV3Schema,configurationDigest}=require('../../pricing/trusted-configuration');
const {readSource,currentDeclaration}=require('../../pricing/declaration.repository');
const {createExtendedFinalizer}=require('./pricing-extended-response');
const {contextDigest,digest}=require('../../pricing/primitives');
const {resolveOwnedSelection,compatible:packageCompatible}=require('../../pricing/package-resolution');
// Selections are customer input, never model arguments. Retain only through
// completed turns with the same category and active location authority epoch.
async function retainedSelection(turn,scope,client){
 const state=turn.task_snapshot;
 const key=s=>digest({categories:s.category_ids,location:s.location_ref,authority:s.metadata.location_authority});
 if(turn.structured_content?.context?.category_id
  &&!state.category_ids.includes(turn.structured_content.context.category_id))return undefined;
 if(turn.structured_content?.pricing_selection)return turn.structured_content.pricing_selection;
 if(state.metadata.location_authority.status!=='active')return undefined;
 const previous=(await client.query("SELECT m.structured_content,m.task_snapshot,m.processing_status FROM ai_messages m JOIN ai_conversations c ON c.id=m.conversation_id WHERE m.conversation_id=$1 AND c.user_id=$2 AND m.role='user' AND m.sequence_no<$3 ORDER BY m.sequence_no DESC LIMIT 100",
  [scope.conversation_id,scope.user_id,turn.sequence_no])).rows;
 for(const row of previous){
  if(row.processing_status!=='completed'||!row.task_snapshot||key(row.task_snapshot)!==key(state))return undefined;
  if(row.structured_content?.pricing_selection)return row.structured_content.pricing_selection;
 }
 return undefined;
}
function createPricingMarketplace({enabled=false,mode='disabled',transaction:owner,clock=()=>new Date().toISOString(),
 registry,analyticsPolicyRegistry,observations=require('../../pricing/observations.repository'),deploymentGate,admissionProvider,
 database,marker,authorityRegistry}={}){
 if(!enabled)return null;
 if(!['offline_mock','authorized_pilot'].includes(mode)||typeof owner!=='function'||typeof registry?.resolve!=='function')
  throw Error('Explicit trusted Pricing composition required.');
 const synthetic=mode==='offline_mock';
 if(synthetic&&(process.env.NODE_ENV!=='test'||!/^pricing_product_[a-f0-9]{8}$/.test(database)
  ||marker!=='pricing-synthetic:'+database.slice(-8)))throw Error('Isolated synthetic database required.');
 if(!synthetic&&(!deploymentGate||!admissionProvider))throw Error('Explicit pilot/data/policy authorization providers required.');
 if(!synthetic&&(!require('../../pricing/authority-registry').isAuthorityRegistry(authorityRegistry)
  ||authorityRegistry.registry!==registry||authorityRegistry.deploymentGate!==deploymentGate
  ||authorityRegistry.admissionProvider!==admissionProvider||authorityRegistry.analyticsPolicyRegistry!==analyticsPolicyRegistry))
  throw Error('Durable Backend authority composition required; fixture providers cannot authorize a pilot.');
 const trustedRegistry={async resolve(scope,client){
  const c=configurationV3Schema.parse(await registry.resolve(scope,client));
  if(c.policy.environment!==(synthetic?'synthetic_test':'production'))throw Error('Configuration population mismatch.');
  if(!synthetic&&!c.source_registry?.length)throw Error('Approved declaration manifest required.');
  return c;
 }};
 const transaction=work=>owner(async client=>{
  if(synthetic){
   const row=(await client.query("SELECT current_database() AS db,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0];
   if(row?.db!==database||row.marker!==marker)throw Error('Synthetic database marker mismatch.');
  }
  return work(client);
 });
 const turnRepository=createToolEventRepository(),catalog=createCatalogRepository();
 const loadTurn=(scope,client)=>turnRepository.scope(scope,client,true);
 async function selectionFor(scope,client,turn,config,categories){
  turn??=await loadTurn(scope,client);config??=await trustedRegistry.resolve(scope,client);
  categories??=(await client.query(`SELECT id,name FROM categories c WHERE c.is_active AND ${activeCategoryPathSql('c')} AND id=ANY($1::uuid[]) ORDER BY id`,[turn.task_snapshot.category_ids])).rows;
  return resolveOwnedSelection(turn,scope,client,config,categories);
 }
 const loadSelection=async(scope,client)=>(await selectionFor(scope,client)).selection;
 async function authority(scope,client){
  const turn=await loadTurn(scope,client),state=turn.task_snapshot;
  const config=await trustedRegistry.resolve(scope,client);
  const categories=(await client.query(`SELECT id,name,to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS revision FROM categories c WHERE c.is_active AND ${activeCategoryPathSql('c')} AND id=ANY($1::uuid[]) ORDER BY id`,[state.category_ids])).rows;
  const resolved=await selectionFor(scope,client,turn,config,categories),selection=resolved.selection;
  let comparison=null,details=null,binding=null,category=null;
  if(selection?.package_id){
   const p=config.packages.find(p=>p.id===selection.package_id);
   if(p){details=p.details;category=p.category_id;binding={package_id:p.id,...(resolved.text_binding?{text:resolved.text_binding}:{})};}
  }else if(selection?.service_id||selection?.quote_id){
   const row=await readSource(selection.quote_id?'quote':'service',selection.quote_id||selection.service_id,scope.user_id,client);
   if(row.review_status!=='rejected'){details=currentDeclaration(row);category=row.category_id;binding={selection,revision:row.source_revision};}
  }
  if(details&&resolved.claims?.some(claim=>!packageCompatible(details,claim)))details=null;
  if(details&&resolved.expected_details&&digest(details)!==digest(resolved.expected_details))details=null;
  if(details&&state.category_ids.length===1&&category===state.category_ids[0]
   &&config.packages.some(p=>p.category_id===category&&digest(p.details)===digest(details)))
   comparison={category_id:category,currency:details.currency,basis:details.basis,scope:details.scope,
    binding_kind:synthetic?'synthetic_fixture':'trusted_structured_selection',
    binding_ref:digest({binding,configuration:configurationDigest(config)})};
  const location=state.metadata.location;
  const context={context_version:'pricing-context-v1a',context_hash:'0'.repeat(64),
   categories:categories.map(c=>({id:c.id,label:c.name,source_version:digest(c)})),
   geography:location?{location_ref:state.location_ref,authority_revision:state.metadata.location_authority.revision,
    point:{latitude:String(location.latitude),longitude:String(location.longitude)},source_version:digest({location_id:location.source_id}),
    summary:{country_code:location.country_code,city:location.city,district:location.district,input_precision:location.precision,
     match_basis:'published_provider_service_area',population_claim:'eligible_serviceable_listing_subset'}}:null,
   comparison,verified_only:state.verified_only,environment:synthetic?'synthetic_test':'production',
   source_population:synthetic?'synthetic_fixture':'marketplace_public_listings',requested_statistic:'provider_balanced_listing_reference'};
  context.context_hash=contextDigest(context);
  return {owner_scope:scope,state,context,policy:{state:'approved',value:config.policy},
   deadline_at:turn.execution_metadata.deadline_at,client_capability:'pricing-analysis-v1a'};
 }
 const sourceAdapter=createDeclaredSource({registry:trustedRegistry,clock});
 const productFinalizer=createExtendedFinalizer({loadSelection,loadAuthority:authority,registry:trustedRegistry,sourceAdapter,
  analyticsPolicyRegistry,observations,clock});
 const integration=createPricingIntegration({mode,transaction,clock,turnRepository,catalog,sourceAdapter,productFinalizer,
  allowUnpreparedContext:true,authorityProvider:{resolve:authority},deploymentGate,
  admissionProvider:admissionProvider??{resolve:async scope=>({user_id:scope.user_id,conversation_id:scope.conversation_id,
   grant_id:digest({version:'synthetic-pricing-v3',marker}),capability:'pricing-analysis-v1a',
   rollout:'offline_test_only',response_version:CONTRACT_VERSION})}});
 return {integration,transaction};
}
module.exports={createPricingMarketplace,retainedSelection};

function createPricingMarketplaceService(options){
 if(options?.enabled!==true)return null;
 if(typeof options?.responsesClient?.createResponse!=='function'||typeof options.createRuntime!=='function')
  throw Error('Existing runtime and explicit Responses transport required.');
 const composition=createPricingMarketplace(options);if(!composition)return null;
 const runtime=options.createRuntime(options.config,{transaction:composition.transaction,
  pricingIntegration:composition.integration,responsesClient:options.responsesClient});
 const service=require('./conversation.service').createConversationService({config:options.config,runtime,transaction:composition.transaction});
 return {...service,async pricingCapabilities(userId){
  try{return await composition.transaction(async client=>{
   const config=configurationV3Schema.parse(await options.registry.resolve({user_id:userId},client));
   if(options.mode==='authorized_pilot'){
    const gate=await options.deploymentGate.resolve({user_id:userId},client);
    if(gate?.enabled!==true||!gate.pilot_approval||!gate.dataset_approval||!gate.policy_approval||config.policy.environment!=='production')throw Error('Pilot disabled.');
   }else if(config.policy.environment!=='synthetic_test')throw Error('Synthetic configuration required.');
   if(clockNow(options)<config.policy.valid_from||clockNow(options)>=config.policy.valid_until)throw Error('Policy expired.');
   return {enabled:true,response_version:'pricing-product-v2',environment:options.mode==='authorized_pilot'?'approved_pilot':'synthetic_development_only'};
  });}catch{return {enabled:false,response_version:'pricing-product-v2',environment:'synthetic_development_only'};}
 }};
}
function clockNow(options){return options.clock?options.clock():new Date().toISOString();}
module.exports.createPricingMarketplaceService=createPricingMarketplaceService;
