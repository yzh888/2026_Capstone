'use strict';
// Explicit synthetic development composition, never imported by default startup.
const {createPricingIntegration,CONTRACT_VERSION}=require('./pricing-runtime-integration');
const {createToolEventRepository}=require('../repositories/tool-event.repository');
const {createCatalogRepository}=require('../repositories/catalog.repository');
const {createQuotationFinalizer}=require('./pricing-product-response');
const {configurationSchema,readDeclaredCohort,normalized,PENDING_CONFIGURATION}=require('../../pricing/declared-listings');
const {readSource,currentDeclaration}=require('../../pricing/declaration.repository');
const {sourceVersion}=require('../../pricing/source-contract');
const {contextDigest,digest}=require('../../pricing/primitives');
function createPricingDevelopment({enabled=false,transaction:owner,clock=()=>new Date().toISOString(),marker,
  database,configuration=PENDING_CONFIGURATION}={}){
  if(!enabled)return null;
  if(process.env.NODE_ENV!=='test'||typeof owner!=='function'||!/^pricing_product_[a-f0-9]{8}$/.test(database)
    ||!/^pricing-synthetic:[a-f0-9]{8}$/.test(marker)||!database.endsWith(marker.slice(-8)))throw Error('Isolated synthetic development only.');
  const config=configurationSchema.parse(structuredClone(configuration));
  if(config.policy.state==='approved'&&(config.policy.value.environment!=='synthetic_test'
    ||config.policy.value.source_population!=='synthetic_fixture'||config.policy.value.approval.kind!=='test_only'))throw Error('Synthetic policy required.');
  const transaction=work=>owner(async client=>{
    const identity=(await client.query("SELECT current_database() AS db,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()" )).rows[0];
    if(identity?.db!==database||identity.marker!==marker)throw Error('Synthetic database marker mismatch.');
    return work(client);
  });
  const turnRepository=createToolEventRepository(),catalog=createCatalogRepository();
  const loadTurn=(scope,client)=>turnRepository.scope(scope,client,true);
  const loadSelection=async(scope,client)=>(await loadTurn(scope,client)).structured_content?.pricing_selection;
  async function authority(scope,client){
    const turn=await loadTurn(scope,client),state=turn.task_snapshot,selection=turn.structured_content?.pricing_selection;
    const categories=(await client.query("SELECT id,name,to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS revision FROM categories WHERE is_active AND id=ANY($1::uuid[]) ORDER BY id",[state.category_ids])).rows;
    let comparison=null;
    if(selection){
      const kind=selection.quote_id?'quote':'service',id=selection.quote_id||selection.service_id;
      const row=await readSource(kind,id,scope.user_id,client),details=currentDeclaration(row);
      if(details&&row.review_status!=='rejected'&&state.category_ids.length===1&&row.category_id===state.category_ids[0])comparison={
        category_id:row.category_id,currency:details.currency,basis:details.basis,scope:details.scope,
        binding_kind:'synthetic_fixture',binding_ref:digest({selection,revision:row.source_revision,details})};
    }
    const location=state.metadata.location;
    const context={context_version:'pricing-context-v1a',context_hash:'0'.repeat(64),
      categories:categories.map(c=>({id:c.id,label:c.name,source_version:digest(c)})),
      geography:location?{location_ref:state.location_ref,authority_revision:state.metadata.location_authority.revision,
        point:{latitude:String(location.latitude),longitude:String(location.longitude)},
        source_version:digest({location_id:location.source_id}),summary:{country_code:location.country_code,city:location.city,
          district:location.district,input_precision:location.precision,match_basis:'published_provider_service_area',population_claim:'eligible_serviceable_listing_subset'}}:null,
      comparison,verified_only:state.verified_only,environment:'synthetic_test',source_population:'synthetic_fixture',requested_statistic:'provider_balanced_listing_reference'};
    context.context_hash=contextDigest(context);
    return {owner_scope:scope,state,context,policy:config.policy,deadline_at:turn.execution_metadata.deadline_at,client_capability:'pricing-analysis-v1a'};
  }
  // The development database is independently marked before any source read.
  // These values remain explicitly synthetic through Capture, Evidence and DTO.
  const metadata=new Map();
  const syntheticRepository={sourceKind:'offline_synthetic_fixture',async readCohort(request,client,runtime){
    const entries=await readDeclaredCohort(request.context,client,{...runtime,clock});
    for(const entry of entries){
      const normalizedRow=normalized(entry,request.context,config,clock()).candidate;
      const key=sourceVersion(entry.row),o=normalizedRow.kind==='normalized'?normalizedRow.observation:null;
      const value={population:'synthetic_fixture',source_record_version:key,basis:o?.basis??null,scope:o?.scope??null,
        metadata_binding:o?.provenance.metadata_binding??null,price_verified_at:o?.provenance.price_verified_at??null,
        verified_value_digest:o?.provenance.verified_value_digest??null};
      if(metadata.has(key)&&digest(metadata.get(key))!==digest(value))throw Error('Declaration changed without source revision.');
      metadata.set(key,value);
    }
    if(metadata.size>4096)throw Error('Development source cache limit.');
    return {acquisition_version:'pricing-source-read-v1',source_kind:'offline_synthetic_fixture',rows:entries.map(e=>e.row)};
  }};
  const productFinalizer=createQuotationFinalizer({loadSelection,loadContext:async(s,c)=>(await authority(s,c)).context,clock});
  const integration=createPricingIntegration({mode:'offline_mock',transaction,clock,turnRepository,catalog,
    authorityProvider:{resolve:authority},admissionProvider:{resolve:async scope=>({user_id:scope.user_id,conversation_id:scope.conversation_id,
      grant_id:digest({version:'synthetic-product-v1',marker,configuration:config}),capability:'pricing-analysis-v1a',rollout:'offline_test_only',response_version:CONTRACT_VERSION})},
    syntheticRepository,syntheticMetadataProvider:{resolve:async request=>{
      const value=metadata.get(request.source_record_version);if(!value)throw Error('Original declaration snapshot missing.');return structuredClone(value);
    }},productFinalizer,allowUnpreparedContext:true});
  return {integration,transaction};
}
module.exports={createPricingDevelopment};
// Reuses the existing HTTP service and model loop. Tests/development must inject
// their transport; this helper never creates an SDK or chooses a model.
function createPricingDevelopmentService(options){
  if(typeof options?.responsesClient?.createResponse!=='function')throw Error('Explicit development Responses transport required.');
  if(typeof options.createRuntime!=='function')throw Error('Existing V3 runtime factory required.');
  const development=createPricingDevelopment(options);if(!development)return null;
  const runtime=options.createRuntime(options.config,{transaction:development.transaction,
    pricingIntegration:development.integration,responsesClient:options.responsesClient});
  const service=require('./conversation.service').createConversationService({config:options.config,runtime,transaction:development.transaction});
  return {...service,pricingDevelopmentEnabled:true};
}
module.exports.createPricingDevelopmentService=createPricingDevelopmentService;
