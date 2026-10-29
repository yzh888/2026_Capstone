'use strict';

test.each(['Find a service provider.','Please find local providers.','Find a provider in another city.'])('search follow-up preserves only an unchanged destination: %s',text=>{
 const out=require('../../src/ai-v3/services/location-authority.service').language(text);
 expect(out.uncertain||out.destinations.length>0||out.positions.length>0).toBe(text.includes('another city'));
});

test.each(['same','category','location','epoch','failed','intervening change'])('server selection retention: %s',async kind=>{
 const {retainedSelection}=require('../../src/ai-v3/services/pricing-marketplace');
 const state={category_ids:[uuid(1)],location_ref:'owned location',metadata:{location_authority:{status:'active',revision:2}}};
 const prior={task_snapshot:clone(state),structured_content:{pricing_selection:{quote_id:uuid(7002)}},processing_status:'completed'};
 const turn={task_snapshot:clone(state),structured_content:{},sequence_no:8},rows=[prior];
 if(kind==='category')turn.task_snapshot.category_ids=[uuid(2)];
 if(kind==='location')turn.task_snapshot.location_ref='new location';
 if(kind==='epoch')turn.task_snapshot.metadata.location_authority.revision++;
 if(kind==='failed')prior.processing_status='failed';
 if(kind==='intervening change')rows.unshift({...clone(prior),structured_content:{},task_snapshot:{...clone(state),category_ids:[uuid(2)]}});
 const client={query:jest.fn(async()=>({rows}))},scope={user_id:uuid(8001),conversation_id:uuid(8002)};
 expect(await retainedSelection(turn,scope,client)).toEqual(kind==='same'?prior.structured_content.pricing_selection:undefined);
 expect(client.query.mock.calls[0][1]).toEqual([scope.conversation_id,scope.user_id,8]);
});

test('combined migration discovery preserves team 001 through 027, 030, 032 and 033 with Pricing 028/029/031',()=>{
 const {getOrderedSqlFiles,migrationDirectory,validateMigrationOrder}=require('../../database/scripts/common');
 const files=getOrderedSqlFiles(migrationDirectory);
 expect(files).toHaveLength(33);
 expect(files.filter(f=>/^033_/.test(f.filename)).map(f=>f.filename)).toEqual(['033_quote_time_confirmation.sql']);
 expect(files.filter(f=>/^030_/.test(f.filename)).map(f=>f.filename)).toEqual(['030_service_request_decline_reason.sql']);
 expect(files.filter(f=>/^032_/.test(f.filename)).map(f=>f.filename)).toEqual(['032_sensitive_field_encryption.sql']);
 expect(files.filter(f=>f.filename.includes('pricing')).map(f=>f.filename)).toEqual([
  '028_pricing_declarations.sql','029_pricing_observations_and_authority.sql','031_pricing_foreign_key_indexes.sql']);
 expect(files.filter(f=>/^02[4-7]_/.test(f.filename)).map(f=>f.filename)).toEqual(['024_feedback.sql','025_push_notifications.sql','026_service_admin_removal.sql','027_campaigns.sql']);
 expect(()=>validateMigrationOrder(files)).not.toThrow();
});
test('migration order permits numeric allocation gaps without modifying applied-history semantics',()=>{
 const {validateMigrationOrder}=require('../../database/scripts/common');
 expect(()=>validateMigrationOrder(['001_base.sql','023_base.sql','028_pricing_declarations.sql','029_pricing_observations_and_authority.sql']
  .map(filename=>({filename})))).not.toThrow();
});
test.each([
 ['028_first.sql','028_duplicate.sql'],
 ['029_later.sql','028_earlier.sql'],
 ['001_base.sql','unallocated.sql'],
])('migration order rejects duplicate, reversed or malformed prefixes: %j',(first,second)=>{
 const {validateMigrationOrder}=require('../../database/scripts/common');
 expect(()=>validateMigrationOrder([first,second].map(filename=>({filename})))).toThrow();
});

test('durable production startup is default OFF and does no registry I/O',()=>{
 const transaction=jest.fn();
 const factory=require('../../src/ai-v3/services/pricing-production').createProductionPricing;
 expect(factory({transaction,values:{}})).toBeNull();
 expect(factory({transaction,values:{AI_V3_PRICING_ENABLED:'false'}})).toBeNull();
 expect(transaction).not.toHaveBeenCalled();
});
test('enabling production composition without provisioned authority remains unavailable',async()=>{
 const transaction=jest.fn(async work=>work({query:jest.fn()}));
 const p=require('../../src/ai-v3/services/pricing-production').createProductionPricing({transaction,
  values:{AI_V3_PRICING_ENABLED:'true'}});
 expect((await p.pricingCapabilities(uuid(8001))).enabled).toBe(false);
});
test('fixture policy and approval functions cannot authorize the production marketplace entry',()=>{
 const registry={resolve:async()=>setup(true).config},gate={resolve:async()=>({enabled:true})},admissionProvider={resolve:async()=>({})};
 expect(()=>require('../../src/ai-v3/services/pricing-marketplace').createPricingMarketplace({enabled:true,
  mode:'authorized_pilot',transaction:async work=>work({}),registry,deploymentGate:gate,admissionProvider,
  authorityRegistry:{registry,deploymentGate:gate,admissionProvider}})).toThrow(/Durable Backend authority/);
});
test.each(['synthetic_fixture','genuine_marketplace'])('durable authority rejects a marked disposable database even with %s binding',async origin=>{
 const reader=require('../../src/pricing/authority-registry').createAuthorityRegistry({instanceId:uuid(9900),clock:()=>now});
 const client={query:jest.fn(async()=>({rows:[{instance_id:uuid(9900),origin,database:'pricing_product_12345678',marker:'pricing-synthetic:12345678'}]}))};
 await expect(reader.registry.resolve({user_id:uuid(8001)},client)).rejects.toThrow();
 expect(client.query).toHaveBeenCalledTimes(1);
});
test('durable draft contract refuses fixtures and missing declaration admission manifests',()=>{
 const {draftSchema}=require('../../src/pricing/authority-registry');
 expect(draftSchema.safeParse({configuration:setup().config,analytics_policy:null}).success).toBe(false);
 expect(draftSchema.safeParse({configuration:setup(true).config,analytics_policy:null}).success).toBe(false);
});
function durableFixture(){
 const f=setup(true),{contentDigest,createAuthorityRegistry}=require('../../src/pricing/authority-registry');
 f.config.source_registry=[{declaration_id:uuid(600),source_revision:'synthetic-unit-only',declaration_digest:'a'.repeat(64)}];
 const data={configuration:f.config,analytics_policy:null};
 const state={installation:{instance_id:uuid(9900),origin:'genuine_marketplace',database:'mock_only_no_database',marker:null},
  deployment:{enabled:true,version_id:uuid(9901),revision:uuid(9902),changed_by:uuid(8998)},
  version:{id:uuid(9901),...data,content_digest:contentDigest(data),created_by:uuid(8997),created_at:iso(-3000),revoked_at:null},
  approvals:['policy','dataset','pilot'].map(purpose=>({purpose,approved_by:uuid(8998),approved_at:iso(-2000),
   reference:purpose==='policy'?f.config.policy.approval.reference:'SYNTHETIC UNIT ONLY '+purpose,revoked_at:null})),
  admission:{version_id:uuid(9901),grant_id:uuid(9903),admitted_by:uuid(8998),expires_at:iso(1000),revoked_at:null},permitted:true};
 const client={query:jest.fn(async sql=>({rows:sql.includes('pricing_registry_installation i')?[state.installation]
  :sql.includes('pricing_registry_deployment')?[state.deployment]:sql.includes('pricing_registry_versions')?[state.version]
  :sql.includes('pricing_registry_approvals')?state.approvals:sql.includes('pricing_pilot_admissions')?[state.admission]
  :state.permitted?[{id:uuid(8998),user_id:uuid(8998)}]:[]}))};
 return {state,client,reader:createAuthorityRegistry({instanceId:uuid(9900),clock:()=>now})};
}
test('durable reader independently checks all approvals, enrollment and instance on the supplied client',async()=>{
 const f=durableFixture(),scope={user_id:uuid(8001),conversation_id:uuid(8002)};
 expect(await f.reader.registry.resolve(scope,f.client)).toEqual(f.state.version.configuration);
 expect((await f.reader.admissionProvider.resolve(scope,f.client)).rollout).toBe('approved_pilot');
 expect(f.client.query.mock.calls.every(([sql])=>sql.includes('FOR SHARE'))).toBe(true);
});
test.each(['version revoked','content changed','approval revoked','permission revoked','admission expired','deployment disabled','instance changed'])('durable reader fails closed after %s',async kind=>{
 const f=durableFixture(),s=f.state;
 if(kind==='version revoked')s.version.revoked_at=now;
 if(kind==='content changed')s.version.configuration.catalogue_version='changed';
 if(kind==='approval revoked')s.approvals[1].revoked_at=now;
 if(kind==='permission revoked')s.permitted=false;
 if(kind==='admission expired')s.admission.expires_at=now;
 if(kind==='deployment disabled')s.deployment.enabled=false;
 if(kind==='instance changed')s.installation.instance_id=uuid(9991);
 await expect(f.reader.registry.resolve({user_id:uuid(8001)},f.client)).rejects.toThrow();
});
test('a declaration admission digest binds identity, revision, amount and review',async()=>{
 const f=setup(true),{declarationIdentity}=require('../../src/pricing/trusted-configuration'),d=f.entries[0].declaration;
 f.config.source_registry=f.entries.map(e=>({declaration_id:e.declaration.declaration_id,
  source_revision:e.declaration.declared_revision,declaration_digest:declarationIdentity(e.declaration,e.row.category_id)}));
 expect((await f.run()).capture.outcome.result.status).toBe('ok');
 f.entries[0].declaration.declaration_id=uuid(9981);
 f.entries[1].declaration.declared_revision='unapproved-revision';
 const r=(await f.run()).capture.outcome.result;
 expect(r.status).toBe('insufficient_data');expect(r.statistics).toBeNull();
 expect(d.declaration_id).toBe(uuid(9981));
});
test('later review cannot establish earlier verified history, even with a backdated reviewed_at',()=>{
 const f=setup(),events=history(f);
 f.config.allowed_provenance=['independently_verified'];
 for(const e of events){e.snapshot.review_status='verified';e.snapshot.reviewed_by=uuid(8998);
  e.snapshot.reviewed_at=iso(-500);}
 expect(historicalAnalysis(hp(f,events)).status).toBe('insufficient_history');
});
test('review predating provider confirmation cannot enter historical statistics',()=>{
 const f=setup(),events=history(f);f.config.allowed_provenance=['independently_verified'];
 for(const e of events){e.snapshot.review_status='verified';e.snapshot.reviewed_by=uuid(8998);e.snapshot.reviewed_at=iso(-86400000);}
 expect(historicalAnalysis(hp(f,events)).status).toBe('insufficient_history');
});
test('historical reader refuses missing admission and malformed stored contracts',()=>{
 const {createPricingIntegration,CONTRACT_VERSION}=require('../../src/ai-v3/services/pricing-runtime-integration');
 const f=setup(),admissionProvider={resolve:jest.fn()};
 const p=createPricingIntegration({mode:'authorized_pilot',transaction:async work=>work({}),clock:()=>now,
  deploymentGate:{resolve:async()=>null},sourceAdapter:{evidenceVersion:'r3'},admissionProvider,
  turnRepository:{scope:async()=>{}},catalog:{activeCategories:async()=>[]},authorityProvider:{resolve:async()=>{}}});
 const turn={execution_metadata:{pricing_contract:{response_version:CONTRACT_VERSION,grant_id:'a'.repeat(64)}}};
 expect(()=>p.readHistory({status:'pricing_analysis',private_capture:{}},turn)).toThrow();
 expect(()=>p.readHistory({},{})).toThrow();
 expect(admissionProvider.resolve).not.toHaveBeenCalled();
});

test('marketplace service exposes only the guarded configured contract and creates no transport',async()=>{
 const f=setup(),database='pricing_product_12345678',marker='pricing-synthetic:12345678';
 const client={query:jest.fn(async()=>({rows:[{db:database,marker}]}))},transport={createResponse:jest.fn()};
 const {createPricingMarketplaceService}=require('../../src/ai-v3/services/pricing-marketplace');
 const service=createPricingMarketplaceService({enabled:true,mode:'offline_mock',transaction:async work=>work(client),
  clock:()=>now,registry:f.registry,database,marker,config:{enabled:true},responsesClient:transport,
  createRuntime:(_config,options)=>({runTurn:async()=>{},pricingIntegration:options.pricingIntegration})});
 expect(await service.pricingCapabilities(uuid(8001))).toEqual({enabled:true,response_version:'pricing-product-v2',environment:'synthetic_development_only'});
 expect(transport.createResponse).not.toHaveBeenCalled();
 f.config.policy.valid_until=now;
 expect((await service.pricingCapabilities(uuid(8001))).enabled).toBe(false);
});


test('administrator review has a scoped read contract without requiring provider ownership',async()=>{
 const client={},r={declaration_id:uuid(600),source_revision:'revision',amount_minor:'100',currency:'TRY',confirmed_at:now,review_status:'pending'};
 const repo={readSource:jest.fn(async()=>r),currentDeclaration:()=>null};
 const svc=require('../../src/pricing/declaration.service').createDeclarationService({transaction:f=>f(client),repo});
 expect((await svc.getReview('service',uuid(100),uuid(8998))).declaration_id).toBe(r.declaration_id);
 expect(repo.readSource).toHaveBeenCalledWith('service',uuid(100),uuid(8998),client,{reviewer:true});
});
test('pilot admission requires explicit authorization and rejects a revoked gate before reading source',async()=>{
 const {createPricingIntegration,CONTRACT_VERSION}=require('../../src/ai-v3/services/pricing-runtime-integration');
 const scope={user_id:uuid(8001),conversation_id:uuid(8002),turn_id:uuid(8003),task_revision:1};
 const approval={enabled:true,pilot_approval:'TEST CONTRACT ONLY',dataset_approval:'SYNTHETIC DATA ONLY',policy_approval:'NOT DIRECTOR APPROVAL'};
 const gate={resolve:jest.fn(async()=>approval)},turnRepository={scope:jest.fn()};
 const integration=createPricingIntegration({mode:'authorized_pilot',transaction:async f=>f({}),clock:()=>now,
  deploymentGate:gate,sourceAdapter:{evidenceVersion:'r3'},turnRepository,catalog:{activeCategories:async()=>[]},
  authorityProvider:{resolve:jest.fn()},admissionProvider:{resolve:async()=>({user_id:scope.user_id,conversation_id:scope.conversation_id,
   grant_id:'a'.repeat(64),capability:'pricing-analysis-v1a',rollout:'approved_pilot',response_version:CONTRACT_VERSION})}});
 const ticket=await integration.admitRequest(scope,{});expect(ticket).toBeDefined();
 gate.resolve.mockResolvedValue({...approval,enabled:false});
 await expect(integration.context(ticket,scope,runtime)).rejects.toThrow();expect(turnRepository.scope).not.toHaveBeenCalled();
});
test('stale demand window is observed history, not a current numerical forecast',()=>{
 const f=demand(),d=demandAnalysis(f);expect(forecastDemand(d,f.policy,'2026-10-22T00:00:00.000Z').status).toBe('insufficient_history');
});
test('quote declaration freshness and provider identity are checked before comparison',async()=>{
 const f=setup(),result=(await f.run()).capture.outcome.result;
 const row={amount_minor:'250',currency:'TRY',category_id:uuid(1),source_revision:'current',declared_amount_minor:'250',
  declared_currency:'TRY',declared_category_id:uuid(1),declared_revision:'current',details:f.config.packages[0].details,
  review_status:'pending',status:'pending',service_eligible:true,confirmed_at:'2020-01-01T00:00:00.000Z',
  confirmed_by:uuid(400),provider_user_id:uuid(400)};
 const run=()=>require('../../src/pricing/quotation-comparison').compareOwnedQuotation({quoteId:uuid(8501),userId:uuid(8502),
  context:f.input.context,result,client:{},now,policy:f.config.policy,reader:async()=>row});
 expect(await run()).toEqual({status:'cannot_compare',reason:'UNKNOWN_QUOTE_TERMS'});
 row.confirmed_at=now;row.confirmed_by=uuid(999);expect(await run()).toEqual({status:'cannot_compare',reason:'UNKNOWN_QUOTE_TERMS'});
});

// Explicit synthetic observations. Production-shaped fixtures simulate contracts,
// never Director approval or genuine marketplace evidence.
const {fixture,row,now}=require('./slice-b-helpers');
const {uuid,clone,seal}=require('./helpers');
const {createDeclaredSource,verifyDeclaredCapture}=require('../../src/pricing/declared-source-v3');
const {configurationV3Schema}=require('../../src/pricing/trusted-configuration');
const {historicalAnalysis,demandAnalysis,forecastDemand,analyticsPolicySchema}=require('../../src/pricing/observed-analytics');
const {quotationDetails}=require('../../src/pricing/quotation-details');
const {digest}=require('../../src/pricing/primitives');
const runtime={deadline_at:'2026-10-20T00:00:05.000Z'};
function setup(production=false){
 const input=fixture(production),c=input.context.comparison,details={schema_version:'provider-price-declaration-v1',
  currency:c.currency,basis:c.basis,scope:c.scope};
 const config={configuration_version:'pricing-source-configuration-v3',catalogue_version:'synthetic-catalogue-v1',
  policy:input.policy.value,packages:[{id:'synthetic.standard',category_id:uuid(1),details}],
  allowed_provenance:['provider_declared','independently_verified']};
 const entries=[0,1,2].map(n=>{const r=row(n);return {row:r,declaration:{details:clone(details),declared_amount_minor:r.price_minor,
  declared_currency:r.currency,declared_category_id:r.category_id,declared_revision:r.service_revision,
  declaration_id:uuid(600+n),confirmed_by:r.provider_user_id,confirmed_at:r.service_updated_at,review_status:'pending',
  reviewed_by:null,reviewed_at:null,review_reference:null,reviewer_active:false}};});
 const registry={resolve:jest.fn(async()=>clone(config))},read=jest.fn(async()=>clone(entries));
 const source=createDeclaredSource({registry,clock:()=>now,read});
 return {input,config,entries,read,registry,source,run:()=>source.analyze(input.context,{}, {},runtime)};
}
const iso=n=>new Date(Date.parse(now)+n).toISOString();
function history(f){
 return [0,1].flatMap(phase=>f.entries.map((e,n)=>({id:String(phase*3+n+1),service_id:e.row.service_id,
  provider_id:e.row.provider_id,provider_user_id:e.row.provider_user_id,provider_active:true,category_id:uuid(1),
  event_kind:'confirmed',recorded_at:iso((phase? -1:-3)*3600000),
  snapshot:{declaration_id:uuid(610+phase*3+n),source_revision:e.row.service_revision,currency:'TRY',amount_minor:String((n+1)*(phase?110:100)),
   details:clone(f.config.packages[0].details),confirmed_by:e.row.provider_user_id,confirmed_at:iso((phase?-1:-3)*3600000),
   review_status:'pending',reviewed_by:null,reviewed_at:null,areas:e.row.areas.map(({latitude,longitude,radius_km})=>({latitude,longitude,radius_km}))}})));
}
function hp(f,events=history(f)){
 return {events,context:f.input.context,configuration:f.config,coverage_started_at:iso(-86400000),
  periods:[{start:iso(-4*3600000),end:iso(-2*3600000)},{start:iso(-2*3600000),end:now}],now};
}
function demand(){
 const end='2026-10-20T00:00:00.000Z',start='2026-10-08T00:00:00.000Z';
 const buckets=Array.from({length:12},(_,i)=>({start:new Date(Date.parse(start)+i*86400000).toISOString(),
  end:new Date(Date.parse(start)+(i+1)*86400000).toISOString(),count:[2,4,6][i%3]}));
 const policy={version:'synthetic-analytics-v1',history_periods:[{start:iso(-4*3600000),end:iso(-2*3600000)},{start:iso(-2*3600000),end:now}],
  demand_window:{start,end},min_demand_total:12,min_bucket_count:2,season_length:3,holdout_buckets:3,min_training_buckets:6,max_mae:1};
 return {buckets,policy,window:policy.demand_window,coverage_started_at:'2026-10-01T00:00:00.000Z',now};
}
test.each([false,true])('v3 reconstructs complete exact receipt for explicitly synthetic fixture (production-shaped=%s)',async production=>{
 const f=setup(production),out=await f.run(),verified=verifyDeclaredCapture(out.capture,{context:f.input.context,policy:f.input.policy});
 expect(verified.result.status).toBe('ok');expect(verified.result.statistics.median.rounded_minor).toBe('200');
 expect(verified.receipt.leaves).toHaveLength(3);expect(verified.configuration_digest).toBe(digest(f.config));
 if(production){const old=require('../../src/ai-v3/services/pricing-evidence.service');expect(()=>old.verifyCapturedSource(out.capture,{context:f.input.context,policy:f.input.policy})).toThrow();}
});
test.each(['amount','review','owner','package','membership','result','policy'])('v3 rejects tampered %s capture',async field=>{
 const f=setup(),out=await f.run(),c=out.capture;
 if(field==='amount')c.acquisition.rows[0].price_minor='999';
 if(field==='review')c.declarations[0].review_status='rejected';
 if(field==='owner')c.declarations[0].confirmed_by=uuid(999);
 if(field==='package')c.configuration.packages[0].details.scope.label='Different package';
 if(field==='membership')c.acquisition.rows.pop();
 if(field==='result')c.outcome.result.statistics.median.rounded_minor='999';
 if(field==='policy')c.configuration.policy.min_provider_count=1;
 expect(()=>verifyDeclaredCapture(c,{context:f.input.context,policy:f.input.policy})).toThrow();
});
test('registry revocation is checked independently from stored original capture',async()=>{
 const f=setup(),out=await f.run(),hash=digest(f.config);
 await f.source.revalidateConfiguration({}, {},hash);
 f.config.catalogue_version='revoked';await expect(f.source.revalidateConfiguration({}, {},hash)).rejects.toThrow();
 expect(out.capture.configuration.catalogue_version).toBe('synthetic-catalogue-v1');
});
test('synthetic approval cannot be used with production population',async()=>{
 const f=setup(true);f.config.policy.approval.kind='test_only';seal(f.input);
 expect(configurationV3Schema.safeParse(f.config).success).toBe(false);await expect(f.run()).rejects.toThrow();
});
test.each(['owner','reviewer','rejected','stale'])('invalid current %s terms cannot release statistics',async field=>{
 const f=setup(),d=f.entries[0].declaration;
 if(field==='owner')d.confirmed_by=uuid(999);
 if(field==='reviewer'){d.review_status='verified';d.reviewed_by=uuid(999);d.reviewed_at=now;d.review_reference='Synthetic';d.reviewer_active=false;}
 if(field==='rejected')d.review_status='rejected';
 if(field==='stale')d.confirmed_at='2020-01-01T00:00:00.000Z';
 const out=await f.run();expect(out.capture.outcome.result.statistics).toBeNull();
});
test('ambiguous package yields no source query',async()=>{
 const f=setup();f.input.context.comparison=null;seal(f.input);const out=await f.run();
 expect(out.capture.outcome.result.reasons).toContain('COMPARISON_CONTEXT_UNVERIFIED');expect(f.read).not.toHaveBeenCalled();
});
test('historical observations retain provider balance and report observed exact change',()=>{
 const f=setup(),out=historicalAnalysis(hp(f));
 expect(out.status).toBe('observed_changes');expect(out.periods.map(p=>p.median_minor)).toEqual(['200','220']);
 expect(out.change).toEqual({numerator:'20',denominator:'1'});
});
test.each(['sparse','duplicate','future','coverage','scope','revoked','location'])('historical %s returns no price history',field=>{
 const f=setup(),p=hp(f);
 if(field==='sparse')p.events=p.events.filter(e=>e.provider_id===uuid(200));
 if(field==='duplicate')p.events.push(clone(p.events[0]));
 if(field==='future')p.events[0].recorded_at=iso(1);
 if(field==='coverage')p.coverage_started_at=now;
 if(field==='scope')p.events[0].snapshot.details.scope.scope_key='other';
 if(field==='revoked')p.events.push({...clone(p.events[0]),id:'999',recorded_at:iso(-1),snapshot:{...p.events[0].snapshot,review_status:'rejected'}});
 if(field==='location')p.events[0].snapshot.areas=[];
 const out=historicalAnalysis(p);expect(out.status).toBe('insufficient_history');expect(out.periods).toEqual([]);expect(out.change).toBeNull();
});
test('an invalidation event closes the previous source version',()=>{
 const f=setup(),p=hp(f);p.events.push({...clone(p.events[3]),id:'999',event_kind:'invalidated',snapshot:null,recorded_at:iso(-1)});
 expect(historicalAnalysis(p).status).toBe('insufficient_history');
});
test('multiple service versions never become independent providers',()=>{
 const f=setup(),p=hp(f);p.events.forEach(e=>e.provider_id=uuid(200));
 expect(historicalAnalysis(p).status).toBe('insufficient_history');
});
test('complete synthetic daily demand gives reproducible evaluated seasonal baseline',()=>{
 const f=demand(),d=demandAnalysis(f),out=forecastDemand(d,f.policy);
 expect(d.status).toBe('observed');expect(out.status).toBe('forecast');expect(out.predicted_count).toBe(2);
 expect(out.mae).toEqual({numerator:'0',denominator:'1'});expect(out.naive_mae).toEqual({numerator:'8',denominator:'3'});
 expect(forecastDemand(d,f.policy)).toEqual(out);
});
test.each(['no_coverage','incomplete','low_volume','duplicate','negative','future'])('demand %s produces no numerical forecast',field=>{
 const f=demand();
 if(field==='no_coverage')f.coverage_started_at=now;
 if(field==='incomplete')f.buckets.pop();
 if(field==='low_volume')f.buckets.forEach(b=>b.count=0);
 if(field==='duplicate')f.buckets[1]=f.buckets[0];
 if(field==='negative')f.buckets[0].count=-1;
 if(field==='future')f.now=f.window.start;
 const d=demandAnalysis(f);expect(d.status).not.toBe('observed');expect(forecastDemand(d,f.policy)).not.toHaveProperty('predicted_count');
});
test('insufficient training history cannot produce forecast',()=>{
 const f=demand();f.policy.min_training_buckets=100;expect(forecastDemand(demandAnalysis(f),f.policy).status).toBe('insufficient_history');
});
test('chronological holdout quality gate refuses a worse seasonal model',()=>{
 const f=demand();f.buckets.forEach((b,i)=>b.count=i+2);f.policy.max_mae=100;
 expect(forecastDemand(demandAnalysis(f),f.policy).status).toBe('model_quality_insufficient');
});
test('partial or overlapping analytics periods are rejected',()=>{
 const f=demand();f.policy.history_periods[1]=f.policy.history_periods[0];expect(analyticsPolicySchema.safeParse(f.policy).success).toBe(false);
 f.policy.history_periods[1]={start:iso(-2*3600000),end:now};f.policy.demand_window.start='2026-10-08T01:00:00.000Z';
 expect(analyticsPolicySchema.safeParse(f.policy).success).toBe(false);
});
test('marketplace composition remains disabled by default and needs explicit pilot gate',()=>{
 const {createPricingMarketplace}=require('../../src/ai-v3/services/pricing-marketplace');
 expect(createPricingMarketplace()).toBeNull();expect(()=>createPricingMarketplace({enabled:true,mode:'authorized_pilot',transaction:async()=>{},registry:{resolve:async()=>{}}})).toThrow();
});

test.each([['250','above','within','25'],['100','below','below','-50'],['200','equal','within','0']])('quotation %s gets exact money, percentage and interval position',async(amount,relation,position,pct)=>{
 const f=setup(),out=await f.run(),context=clone(f.input.context),loc=uuid(8500);
 context.geography.source_version=digest({location_id:loc});
 const reader=async()=>({amount_minor:amount,currency:'TRY',category_id:uuid(1),source_revision:'current',
  declared_amount_minor:amount,declared_currency:'TRY',declared_category_id:uuid(1),declared_revision:'current',
  details:f.config.packages[0].details,review_status:'pending',status:'pending',service_eligible:true,location_id:loc});
 const comparison=await require('../../src/pricing/quotation-comparison').compareOwnedQuotation({quoteId:uuid(8501),userId:uuid(8502),context,
  result:out.capture.outcome.result,client:{},now,reader});
 const value=quotationDetails(comparison,out.capture.outcome.result);
 expect(value.median_relation).toBe(relation);expect(value.interval_position).toBe(position);
 expect(value.percentage_difference).toEqual({numerator:pct,denominator:'1'});
 expect(value.message).toMatch(/does not establish market-wide fairness/);
});
test('zero reference denominator permits money difference but never percentage',async()=>{
 const f=setup();f.entries.forEach(e=>{e.row.price_minor='0';e.declaration.declared_amount_minor='0';});
 f.config.policy.zero_price_rule='allow_confirmed_zero';seal(f.input);
 const result=(await f.run()).capture.outcome.result,loc=uuid(8500),context=clone(f.input.context);
 context.geography.source_version=digest({location_id:loc});
 const comparison=await require('../../src/pricing/quotation-comparison').compareOwnedQuotation({quoteId:uuid(8501),userId:uuid(8502),context,
  result,client:{},now,reader:async()=>({amount_minor:'1',currency:'TRY',category_id:uuid(1),source_revision:'current',
   declared_amount_minor:'1',declared_currency:'TRY',declared_category_id:uuid(1),declared_revision:'current',
   details:f.config.packages[0].details,review_status:'pending',status:'pending',service_eligible:true,location_id:loc})});
 const value=quotationDetails(comparison,result);expect(value.absolute_difference).toEqual({numerator:'1',denominator:'1'});
 expect(value.percentage_difference).toBeNull();expect(value.message).toMatch(/median is zero/);
});
test('malformed historical timestamps cannot establish freshness',()=>{
 const f=setup(),p=hp(f);delete p.events[0].snapshot.confirmed_at;
 expect(historicalAnalysis(p).status).toBe('insufficient_history');
});
test('historical event order is canonical even when repository returns descending rows',()=>{
 const f=setup(),p=hp(f),a=historicalAnalysis(p);p.events.reverse();expect(historicalAnalysis(p)).toEqual(a);
});
