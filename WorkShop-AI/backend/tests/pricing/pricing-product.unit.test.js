'use strict';
const {clone,uuid}=require('./helpers');
const {fixture,row,now}=require('./slice-b-helpers');
const {declarationSchema}=require('../../src/pricing/declaration-contract');
const {currentDeclaration,readSource}=require('../../src/pricing/declaration.repository');
const {createDeclarationService}=require('../../src/pricing/declaration.service');
const {createDeclaredPricingService,PENDING_CONFIGURATION,DECLARED_LISTING_SQL}=require('../../src/pricing/declared-listings');
const {compareOwnedQuotation,comparisonSchema}=require('../../src/pricing/quotation-comparison');
const {digest}=require('../../src/pricing/primitives');
const {createPricingDevelopment}=require('../../src/ai-v3/services/pricing-development');
function setup(){
 const input=fixture(true),c=input.context.comparison;
 const details={schema_version:'provider-price-declaration-v1',basis:c.basis,scope:c.scope,currency:c.currency};
 const config={policy:input.policy,allowed_provenance:['provider_declared'],packages:[details]};
 const entries=[0,1,2].map(n=>{const r=row(n);return {row:r,declaration:{details:clone(details),declared_amount_minor:r.price_minor,
  declared_currency:r.currency,declared_category_id:r.category_id,declared_revision:r.service_revision,
  confirmed_at:r.service_updated_at,review_status:'pending'}};});
 const read=jest.fn(async()=>clone(entries)),policyRegistry={resolve:async()=>config};
 const run=()=>createDeclaredPricingService({clock:()=>now,contextProvider:{resolve:async()=>input.context},policyRegistry,read})
  .analyze({}, {query:jest.fn()}, {deadline_at:'2026-10-20T00:00:05.000Z'});
 return {input,details,config,entries,read,run};
}
test('explicit declarations have no guessed legacy defaults',()=>{
 const f=setup();expect(declarationSchema.safeParse(f.details).success).toBe(true);
 expect(declarationSchema.safeParse({}).success).toBe(false);
 for(const field of ['basis','scope','currency']){const d=clone(f.details);delete d[field];expect(declarationSchema.safeParse(d).success).toBe(false);}
 expect(declarationSchema.safeParse({...f.details,verified:true}).success).toBe(false);
});
test.each(['amount_minor','currency','category_id','source_revision'])('source change in %s invalidates confirmation',field=>{
 const f=setup(),e=f.entries[0],r={...e.declaration,amount_minor:e.row.price_minor,currency:e.row.currency,category_id:e.row.category_id,source_revision:e.row.service_revision};
 expect(currentDeclaration(r)).toEqual(f.details);r[field]='changed';expect(currentDeclaration(r)).toBeFalsy();
});
test('pending policy fails closed without any source query',async()=>{
 const f=setup();Object.assign(f.config,PENDING_CONFIGURATION);const out=await f.run();
 expect(out.result.statistics).toBeNull();expect(out.result.reasons).toContain('POLICY_NOT_APPROVED');expect(f.read).not.toHaveBeenCalled();
});
test('configured provider declarations produce exact explicitly listed reference, not paid-market data',async()=>{
 const f=setup(),out=await f.run();expect(out.result.status).toBe('ok');expect(out.result.statistics.median.rounded_minor).toBe('200');
 expect(out.result.data_source.claim).toBe('provider_reported_listing_reference');expect(out.claim).toBe('not_paid_job_market_average');
 expect(out.facts.every(r=>r.origin==='provider_declared')).toBe(true);expect(out.result.limitations).toContain('NOT_PAID_MARKET_DATA');
});
test.each(['basis','scope','inclusions','quantity','currency'])('incompatible %s is excluded rather than pooled',async field=>{
 const f=setup(),d=f.entries[0].declaration.details;
 if(field==='basis')d.basis.unit='hour';if(field==='quantity')d.basis.quantity='2';if(field==='scope')d.scope.scope_key='other-job';
 if(field==='inclusions')d.scope.inclusions.materials=d.scope.inclusions.materials==='excluded'?'included':'excluded';if(field==='currency')d.currency.code='EUR';
 const out=await f.run();expect(out.result.status).toBe('insufficient_data');expect(out.result.statistics).toBeNull();
});
test('unknown legacy metadata cannot become a comparable observation',async()=>{
 const f=setup();f.entries[0].declaration=null;const out=await f.run();expect(out.result.statistics).toBeNull();expect(out.result.reasons).toContain('UNRESOLVED_COMPARABILITY');
});
test('declared prices do not become independently verified through provider profile verification',async()=>{
 const f=setup();f.config.allowed_provenance=['independently_verified'];const out=await f.run();
 expect(out.result.statistics).toBeNull();expect(out.result.reasons).toContain('SOURCE_PROVENANCE_UNVERIFIED');
});
test('stale confirmation cannot manufacture a reference range',async()=>{
 const f=setup();for(const e of f.entries)e.declaration.confirmed_at='2020-01-01T00:00:00.000Z';expect((await f.run()).result.statistics).toBeNull();
});
test('insufficient providers suppress statistics',async()=>{const f=setup();f.entries.splice(1);expect((await f.run()).result.statistics).toBeNull();});
test('cohort SQL retains the exact accepted eligibility and sentinel query',()=>{
 expect(DECLARED_LISTING_SQL).toContain('LIMIT 257');expect(DECLARED_LISTING_SQL).toContain('d.confirmed_by=e.provider_user_id');
 expect(DECLARED_LISTING_SQL).toContain("p.operational_status='active'");expect(DECLARED_LISTING_SQL).not.toContain('review_reference');
});
test('quote ownership is SQL constrained before amount materializes',async()=>{
 const client={query:jest.fn(async()=>({rows:[]}))};await expect(readSource('quote',uuid(9),uuid(8),client)).rejects.toMatchObject({code:'PRICING_SOURCE_NOT_FOUND'});
 expect(client.query.mock.calls[0][0]).toContain('r.customer_id=$2');expect(client.query.mock.calls[0][1]).toEqual([uuid(9),uuid(8)]);
});
function quoteFixture(){const f=setup(),e=f.entries[0],r={...e.declaration,id:uuid(9),amount_minor:'300',declared_amount_minor:'300',currency:'TRY',category_id:uuid(1),
 source_revision:e.row.service_revision,status:'pending',location_id:uuid(77),expires_at:'2026-10-21T00:00:00.000Z'};
 f.input.context.geography.source_version=digest({location_id:r.location_id});f.input.context.geography.summary.input_precision='area_centre';
 const result={status:'ok',expires_at:'2026-10-20T00:00:05.000Z',statistics:{median:{exact_minor:{numerator:'401',denominator:'2'}}}};
 const run=()=>compareOwnedQuotation({quoteId:r.id,userId:uuid(8),context:f.input.context,result,client:{},now,reader:async()=>r});return {...f,r,result,run};}
test('owned quote difference uses exact signed rational minor units',async()=>{
 const f=quoteFixture(),out=await f.run();expect(out.difference_from_median).toEqual({numerator:'199',denominator:'2'});
 expect(out.reference_median_exact).toEqual({numerator:'401',denominator:'2'});expect(out.message).toContain('not an overpriced or fairness verdict');
 expect(comparisonSchema.safeParse({...out,message:'This is unfair'}).success).toBe(false);
});
test('below-reference quote difference retains its negative sign',async()=>{const f=quoteFixture();f.r.amount_minor=f.r.declared_amount_minor='100';expect((await f.run()).difference_from_median.numerator).toBe('-201');});
test.each(['expired','withdrawn','unknown','currency','location','scope','unavailable'])('quote cannot compare when %s',async kind=>{
 const f=quoteFixture();if(kind==='expired')f.r.expires_at='2020-01-01T00:00:00.000Z';if(kind==='withdrawn')f.r.status='withdrawn';if(kind==='unknown')f.r.details=null;
 if(kind==='currency')f.r.currency='EUR';if(kind==='location')f.r.location_id=uuid(78);if(kind==='scope')f.r.details.scope.scope_key='other';if(kind==='unavailable')f.result.status='insufficient_data';
 expect((await f.run()).status).toBe('cannot_compare');
});
test('provider confirmation uses transaction and refuses changed source before writing',async()=>{
 const f=setup(),r={id:uuid(1),category_id:uuid(1),amount_minor:'100',currency:'TRY',source_revision:'revision'},client={};
 const repo={readSource:jest.fn(async()=>r),declare:jest.fn(),currentDeclaration};
 const service=createDeclarationService({transaction:work=>work(client),repo});
 await expect(service.confirm('service',r.id,uuid(8),{details:f.details,expected_amount_minor:'101',expected_revision:'revision'})).rejects.toMatchObject({code:'PRICE_CHANGED'});
 expect(repo.declare).not.toHaveBeenCalled();expect(repo.readSource).toHaveBeenCalledWith('service',r.id,uuid(8),client,{provider:true,lock:true});
});
test('development composition is disabled by default and cannot accept a production policy',()=>{
 expect(createPricingDevelopment()).toBeNull();const f=setup();
 expect(()=>createPricingDevelopment({enabled:true,transaction:()=>{},database:'pricing_product_12345678',marker:'pricing-synthetic:12345678',configuration:f.config})).toThrow('Synthetic policy required');
});
test('quotation question preserves existing location authority without authorizing a destination',async()=>{
 const {language,prepareLocationAuthority,hasActiveLocationAuthority}=require('../../src/ai-v3/services/location-authority.service');
 expect(language('Is the quotation I received reasonable compared with comparable local listings?').uncertain).toBe(false);
 expect(language('How much does a plumber cost in my area?').uncertain).toBe(false);
 const {initialTaskState}=require('../../src/ai-v3/orchestration/conversation-state');
 const conversationId=uuid(90),locationId=uuid(77),state=initialTaskState();
 const ref=require('../../src/ai-v3/services/location.service').createLocationService({secret:Buffer.alloc(32,9)}).issueLocation(locationId,{conversation_id:conversationId});
 state.location_ref=ref;state.metadata.revision=1;state.metadata.field_status.location_ref='user_confirmed';
 state.metadata.location={ref,source:'database_location',precision:'area_centre',source_id:locationId,latitude:41,longitude:29,country_code:'TR',city:'Synthetic City',district:null};
 state.metadata.location_authority={status:'active',revision:1,source_message_id:uuid(91),source_sequence_no:1,quotes:['I need plumbing in Synthetic City.'],kind:'service_text',target_location_id:locationId,active_ref:ref,clarification_message_id:null};
 expect(hasActiveLocationAuthority(state)).toBe(true);
 const result=await prepareLocationAuthority(state,{id:uuid(92),sequence_no:3,body:'How much does a plumber cost in my area in a different city?',structured_content:{context:null}},
  {conversationId,client:{query:async()=>({rows:[]})},catalog:{matchingPlaceLabel:async()=>[],publicPlaceMentionExists:async()=>false}});
 expect(result.revoke).toBe(true);expect(hasActiveLocationAuthority(result.state)).toBe(false);
 expect(result.state.metadata.location_authority).toMatchObject({status:'pending',kind:'conflict',revision:2,target_location_id:null});
 expect(language('Is the quotation I received reasonable compared with comparable local listings in another city?').uncertain).toBe(true);
 expect(language('Is the quotation I received reasonable compared with comparable local listings? Use another location.').uncertain).toBe(true);
});
test('provider cannot self-review or approve stale declaration metadata',async()=>{
 const client={},r={confirmed_by:uuid(8),source_revision:'current',declaration_id:uuid(1)};
 const repo={readSource:async()=>r,currentDeclaration:()=>true,review:jest.fn()};
 const service=createDeclarationService({transaction:f=>f(client),repo});
 await expect(service.review('service',uuid(2),uuid(8),{declaration_id:uuid(1),expected_revision:'current',status:'verified',reference:'Synthetic evidence'})).rejects.toMatchObject({code:'PRICE_REVIEW_CONFLICT'});
 await expect(service.review('service',uuid(2),uuid(9),{declaration_id:uuid(1),expected_revision:'stale',status:'verified',reference:'Synthetic evidence'})).rejects.toMatchObject({code:'PRICE_REVIEW_CONFLICT'});
 expect(repo.review).not.toHaveBeenCalled();
});
test('owned but unlinked quotation returns cannot_compare rather than borrowing a service',async()=>{
 const f=quoteFixture();f.r.service_eligible=false;expect(await f.run()).toEqual({status:'cannot_compare',reason:'CONTEXT_MISMATCH'});
});
test('unprepared development context still requires a current owner-bound capability ticket',async()=>{
 const {createPricingIntegration,CONTRACT_VERSION}=require('../../src/ai-v3/services/pricing-runtime-integration');
 const scope={user_id:uuid(8),conversation_id:uuid(9),turn_id:uuid(10),task_revision:0};
 const grant={user_id:scope.user_id,conversation_id:scope.conversation_id,grant_id:'a'.repeat(64),capability:'pricing-analysis-v1a',rollout:'offline_test_only',response_version:CONTRACT_VERSION};
 const turnRepository={scope:jest.fn()},admissionProvider={resolve:jest.fn(async()=>grant)},client={query:jest.fn()};
 const integration=createPricingIntegration({mode:'offline_mock',clock:()=>now,transaction:f=>f(client),turnRepository,
  admissionProvider,authorityProvider:{resolve:async()=>{}},catalog:{activeCategories:async()=>[]},
  productFinalizer:{prepare:async()=>{},validate:async()=>{}},allowUnpreparedContext:true});
 const runtime={deadline_at:'2026-10-20T00:00:05.000Z'};
 await expect(integration.context({},scope,runtime)).rejects.toMatchObject({code:'PRICING_CAPABILITY_REQUIRED'});
 const ticket=await integration.admitRequest(scope,client,{pricing_response_version:'pricing-product-v1'});
 admissionProvider.resolve.mockResolvedValue(null);
 await expect(integration.context(ticket,scope,runtime)).rejects.toMatchObject({code:'PRICING_CAPABILITY_REQUIRED'});
 expect(turnRepository.scope).not.toHaveBeenCalled();
});

describe('declared source known exclusion versus unknown comparability',()=>{
 function cohort(){
  const input=fixture(false),details={schema_version:'provider-price-declaration-v1',
   currency:clone(input.context.comparison.currency),basis:clone(input.context.comparison.basis),scope:clone(input.context.comparison.scope)};
  const config={configuration_version:'pricing-source-configuration-v3',catalogue_version:'explicit-synthetic-regression',
   policy:clone(input.policy.value),packages:[{id:'target',category_id:uuid(1),details:clone(details)}],allowed_provenance:['provider_declared']};
  function entry(n,terms=details){const r=row(n);return {row:r,declaration:{details:clone(terms),declared_amount_minor:r.price_minor,
   declared_currency:r.currency,declared_category_id:r.category_id,declared_revision:r.service_revision,confirmed_at:r.service_updated_at,
   review_status:'pending',declaration_id:uuid(700+n),confirmed_by:r.provider_user_id,reviewed_by:null,reviewed_at:null,
   review_reference:null,reviewer_active:false}};}
  const entries=[entry(0),entry(1),entry(2)];
  function approve(terms){config.packages.push({id:'explicit-extra-'+config.packages.length,category_id:uuid(1),details:clone(terms)});
   config.policy.currencies=config.policy.currencies.filter(c=>c.code!==terms.currency.code).concat(clone(terms.currency)).sort((a,b)=>a.code.localeCompare(b.code));
   config.policy.policy_digest=require('../../src/pricing/primitives').policyDigest(config.policy);}
  const run=async()=>{const {createDeclaredSource}=require('../../src/pricing/declared-source-v3');
   const adapter=createDeclaredSource({registry:{resolve:async()=>clone(config)},clock:()=>now,read:async()=>clone(entries)});
   return (await adapter.analyze(input.context,{}, {},{deadline_at:new Date(Date.parse(now)+5000).toISOString()})).capture;};
  return {input,details,config,entries,entry,approve,run};
 }
 test('current UI AUD declaration is unknown until its whole package and currency registry are explicitly configured',async()=>{
  const f=cohort(),terms=require('../../src/pricing/service-pricing').declarationDetails({name:'Plumbing',slug:'plumbing'},'AUD',
   {priceKind:'fixed',unit:'job',inclusions:{labor:true,materials:false,tax:true,travel:true}});
  const fourth=f.entry(3,terms);fourth.row.currency=fourth.declaration.declared_currency='AUD';f.entries.push(fourth);
  const red=await f.run();expect(red.analysis_input.batch.candidates[3]).toMatchObject({kind:'rejected_source',reasons:['UNKNOWN_SCOPE']});
  expect(red.outcome.result).toMatchObject({status:'insufficient_data',statistics:null,reasons:['UNRESOLVED_COMPARABILITY']});
  f.approve(terms);const green=await f.run();expect(green.analysis_input.batch.candidates).toHaveLength(4);
  expect(green.outcome.result).toMatchObject({status:'ok',statistics:{median:{rounded_minor:'200'}},
   accounting:{candidate_count:4,sample_count:3,excluded_count:1,independent_provider_count:3}});
 });
 test('explicitly configured incompatible scope is a known exclusion, never pooled',async()=>{
  const f=cohort(),terms=clone(f.details);terms.scope.scope_key='plumbing.other-approved-job';f.approve(terms);f.entries.push(f.entry(3,terms));
  const r=(await f.run()).outcome.result;expect(r).toMatchObject({status:'ok',statistics:{median:{rounded_minor:'200'}},
   accounting:{candidate_count:4,sample_count:3,excluded_count:1}});
 });
 test('a valid fourth independent comparable provider recalculates the median',async()=>{
  const f=cohort();f.entries.push(f.entry(3));const r=(await f.run()).outcome.result;
  expect(r).toMatchObject({status:'ok',statistics:{median:{rounded_minor:'250'}},accounting:{sample_count:4,independent_provider_count:4}});
 });
 test('another comparable service from one provider is provider-balanced rather than counted as a fourth provider',async()=>{
  const f=cohort(),extra=f.entry(3);extra.row.provider_id=f.entries[0].row.provider_id;extra.row.provider_user_id=f.entries[0].row.provider_user_id;
  extra.declaration.confirmed_by=extra.row.provider_user_id;extra.row.price_minor=extra.declaration.declared_amount_minor='900';f.entries.push(extra);
  const r=(await f.run()).outcome.result;expect(r).toMatchObject({status:'ok',statistics:{median:{rounded_minor:'300'}},
   accounting:{sample_count:4,independent_provider_count:3}});
 });
 test.each(['missing','unapproved_scope','stale_revision','foreign_confirmer','not_admitted','rejected_review','future_confirmation'])
 ('%s metadata never becomes a known exclusion or a comparable price',async kind=>{
  const f=cohort(),extra=f.entry(3);f.entries.push(extra);
  if(kind==='missing')extra.declaration=null;
  if(kind==='unapproved_scope')extra.declaration.details.scope.scope_key='unknown-job';
  if(kind==='stale_revision')extra.declaration.declared_revision='old-revision';
  if(kind==='foreign_confirmer')extra.declaration.confirmed_by=uuid(999);
  if(kind==='not_admitted')f.config.source_registry=f.entries.slice(0,3).map(e=>({declaration_id:e.declaration.declaration_id,
   source_revision:e.declaration.declared_revision,declaration_digest:require('../../src/pricing/trusted-configuration').declarationIdentity(e.declaration,e.row.category_id)}));
  if(kind==='rejected_review')extra.declaration.review_status='rejected';
  if(kind==='future_confirmation')extra.declaration.confirmed_at=new Date(Date.parse(now)+1000).toISOString();
  const c=await f.run(),candidate=c.analysis_input.batch.candidates[3];expect(candidate.kind).toBe('rejected_source');
  expect(candidate.reasons).toContain('UNKNOWN_SCOPE');expect(candidate.reasons).not.toContain('CURRENCY_MISMATCH');
  expect(c.outcome.result).toMatchObject({status:'insufficient_data',statistics:null});
 });
 test('malformed declaration is rejected by the actual strict source boundary',async()=>{
  const f=cohort(),extra=f.entry(3);delete extra.declaration.details.scope;f.entries.push(extra);await expect(f.run()).rejects.toHaveProperty('name','ZodError');
 });
 test('expired confirmation contributes no sample and cannot satisfy the provider floor',async()=>{
  const f=cohort();f.entries[2].declaration.confirmed_at='2020-01-01T00:00:00.000Z';const r=(await f.run()).outcome.result;
  expect(r.status).toBe('insufficient_data');expect(r.statistics).toBeNull();expect(r.accounting.sample_count).toBe(2);
 });
 test('untrusted source class is not converted to a harmless scope mismatch',async()=>{
  const f=cohort();f.config.allowed_provenance=['independently_verified'];const r=(await f.run()).outcome.result;
  expect(r.statistics).toBeNull();expect(r.reasons).toContain('SOURCE_PROVENANCE_UNVERIFIED');
 });
});
