'use strict';
// Version 3 only: original source rows PLUS current provider declarations.
// Neither a digest nor a model/client field grants approval.
const {z}=require('zod');
const {PUBLIC_LISTING_SQL}=require('./pricing.repository');
const {canAcquire}=require('./pricing.service');
const {normalized}=require('./declared-listings');
const {configurationFor,configurationV3Schema,legacyConfiguration,same,configurationDigest,admittedDeclaration}=require('./trusted-configuration');
const {analysisInputSchema}=require('./schemas');
const {acquisitionSchema,outcomeSchema,queryIdentity,sourceVersion,validateAcquisition,boundedCall}=require('./source-contract');
const {analyzeComparablePrices}=require('./analysis');
const {digest}=require('./primitives');
const SQL=`WITH eligible AS (${PUBLIC_LISTING_SQL})
SELECT e.*, CASE WHEN d.id IS NULL THEN NULL ELSE jsonb_build_object(
 'details',d.details,'declared_amount_minor',d.amount_minor::text,'declared_currency',d.currency,
 'declared_category_id',d.category_id,'declared_revision',d.source_revision,
 'confirmed_at',to_char(d.confirmed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
 'review_status',d.review_status,'declaration_id',d.id,'confirmed_by',d.confirmed_by,
 'reviewed_by',d.reviewed_by,'review_reference',d.review_reference,
 'reviewed_at',to_char(d.reviewed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
 'reviewer_active',EXISTS(SELECT 1 FROM users a JOIN user_roles ar ON ar.user_id=a.id
 JOIN roles r ON r.id=ar.role_id WHERE a.id=d.reviewed_by AND a.account_status='active' AND r.code='admin'))
 END AS declaration FROM eligible e LEFT JOIN pricing_declarations d ON d.service_id=e.service_id
 ORDER BY e.service_id`;
const declarationRecordSchema=z.object({
 details:require('./declaration-contract').declarationSchema,
 declared_amount_minor:require('./schemas').minorSchema,declared_currency:z.string().length(3),
 declared_category_id:z.string().uuid(),declared_revision:z.string().max(40),
 confirmed_at:require('./schemas').instantSchema,review_status:z.enum(['pending','verified','rejected']),
 declaration_id:z.string().uuid(),confirmed_by:z.string().uuid(),reviewed_by:z.string().uuid().nullable(),
 reviewed_at:require('./schemas').instantSchema.nullable(),review_reference:z.string().min(1).max(500).nullable(),
 reviewer_active:z.boolean(),
}).strict();
const captureV3Schema=z.object({capture_version:z.literal('pricing-source-capture-v3'),
 analysis_input:analysisInputSchema,outcome:outcomeSchema,acquisition:acquisitionSchema.nullable(),
 configuration:configurationV3Schema,declarations:z.array(declarationRecordSchema.nullable()).max(257)}).strict();
function candidate(entry,context,config,now){
 let d=entry.declaration;
 if(d){
  d=declarationRecordSchema.parse(d);
  if(!admittedDeclaration(config,d,entry.row.category_id)||d.confirmed_by!==entry.row.provider_user_id||d.confirmed_at>now
    ||d.review_status!=='pending'&&(!d.reviewer_active||!d.reviewed_by||d.reviewed_by===d.confirmed_by
      ||!d.review_reference||!d.reviewed_at||d.reviewed_at<d.confirmed_at||d.reviewed_at>now)) d=null;
 }
 const cfg=legacyConfiguration(config);
 cfg.packages=config.packages.filter(p=>p.category_id===entry.row.category_id).map(p=>p.details);
 return normalized({row:entry.row,declaration:d},context,cfg,now).candidate;
}
function makeReceipt(context,policy,batch,result){
 const leaves=batch.candidates.map(require('../ai-v3/services/pricing-evidence.service').sourceLeaf);
 const attestation=batch.state!=='not_requested'&&context.environment==='synthetic_test'
  ?digest({version:'synthetic-fixture-label-only-v1',population:'synthetic_fixture'}):null;
 return {receipt_version:'pricing-acquisition-receipt-v1',kind:batch.state==='not_requested'?'assessment_only':batch.has_more?'truncated_prefix':'complete_cohort',
  context_snapshot:context,policy_snapshot:policy,query_version:'public-listing-cohort-v1',query_identity:batch.query_identity,
  source_acquired_at:batch.acquired_at,source_snapshot_digest:batch.snapshot_digest,leaves,
  membership_digest:batch.state==='not_requested'?null:digest({leaves,has_more:batch.has_more,source_population_attestation:attestation}),
  source_population_attestation:attestation,assessment_stage:result.evaluation_stage,has_more:batch.has_more};
}
function verifyDeclaredCapture(raw,authority){
 const c=captureV3Schema.parse(raw),i=c.analysis_input,{context,policy,batch}=i;
 const config=configurationFor(c.configuration,context,i.as_of);
 if(!same(context,authority.context)||!same(policy,authority.policy)||!same(policy,{state:'approved',value:config.policy}))
  throw Error('Pricing source authority changed.');
 let rows=[];
 if(batch.state==='not_requested'){
  if(c.acquisition!==null||c.declarations.length)throw Error('Unexpected acquisition.');
 }else{
  rows=validateAcquisition(c.acquisition,context,context.environment==='production'?'marketplace_schema':'offline_synthetic_fixture');
  if(c.declarations.length!==rows.length||c.acquisition.rows.some((r,n)=>r.service_id!==rows[n]?.service_id)
   ||batch.candidates.length!==Math.min(rows.length,256)||batch.has_more!==(rows.length===257)
   ||batch.query_identity!==queryIdentity(context,policy)||batch.acquired_at>i.as_of
   ||batch.snapshot_digest!==digest({version:'pricing-source-snapshot-v1',rows:rows.map(sourceVersion),has_more:rows.length===257}))
    throw Error('Incomplete source commitment.');
  const ceiling=batch.acquired_at.slice(0,23)+'000Z';
  if(rows.some(r=>['service_revision','category_revision','provider_revision','account_revision'].some(k=>r[k]>ceiling)
   ||r.areas.some(a=>a.created_at>ceiling||a.location_revision>ceiling)))throw Error('Future source.');
  rows.slice(0,256).forEach((row,n)=>{
   if(!same(batch.candidates[n],candidate({row,declaration:c.declarations[n]},context,config,batch.acquired_at)))
    throw Error('Declaration or selected row commitment changed.');
  });
 }
 const result=analyzeComparablePrices(i),receipt=makeReceipt(context,policy,batch,result);
 if(!same(result,c.outcome.result)||!same(receipt,c.outcome.private_manifest))throw Error('Pricing capture mismatch.');
 return {receipt,result,configuration_digest:configurationDigest(config),
  declaration_digest:digest(c.declarations),population:context.environment==='production'?'authorized_provider_listings':'synthetic_fixture'};
}
function createDeclaredSource({registry,clock,read}){
 if(typeof registry?.resolve!=='function'||typeof clock!=='function')throw TypeError('Trusted registry and clock required.');
 return Object.freeze({
  evidenceVersion:'r3',
  async analyze(context,scope,client,runtime){
   const config=configurationFor(await registry.resolve(scope,client),context,clock());
   const policy={state:'approved',value:config.policy};
   const batch={batch_version:'pricing-cohort-v1a',state:'not_requested',acquired_at:null,population:context.source_population,
    query_identity:null,candidates:[],has_more:false,known_geography_exclusions:null,snapshot_digest:null};
   let entries=[];
   if(canAcquire(context,policy,clock())){
    if(runtime.lockSources&&!read){
     // A complete cohort also commits absent members. Selected-row locks alone
     // cannot prevent a concurrent listing/coverage insert or role deletion.
     // Bounded finalization holds the source relations stable until commit.
     await client.query('LOCK TABLE services,providers,users,categories,user_roles,roles,provider_service_areas,locations,pricing_declarations IN SHARE MODE');
    }
    if(read)entries=await boundedCall(()=>read(context,client,runtime),{...runtime,clock});
    else{
     const result=await boundedCall(()=>client.query({text:SQL,values:[context.categories[0].id,context.verified_only,
      context.geography.point.latitude,context.geography.point.longitude],query_timeout:5000}),{...runtime,clock});
     entries=result.rows.map(({declaration,...row})=>({row,declaration}));
    }
    const rows=validateAcquisition({acquisition_version:'pricing-source-read-v1',
     source_kind:context.environment==='production'?'marketplace_schema':'offline_synthetic_fixture',rows:entries.map(e=>e.row)},
      context,context.environment==='production'?'marketplace_schema':'offline_synthetic_fixture');
    if(entries.length!==rows.length||entries.some((e,n)=>e.row.service_id!==rows[n].service_id))throw Error('Unordered or duplicate acquisition.');
    if(runtime.lockSources&&!read&&rows.length){
     const ids=rows.map(r=>r.service_id);
     await client.query("SELECT s.id FROM services s JOIN providers p ON p.id=s.provider_id JOIN users u ON u.id=p.user_id JOIN categories c ON c.id=s.category_id WHERE s.id=ANY($1::uuid[]) ORDER BY s.id FOR SHARE OF s,p,u,c",[ids]);
     await client.query("SELECT id FROM pricing_declarations WHERE service_id=ANY($1::uuid[]) ORDER BY id FOR SHARE",[ids]);
     await client.query("SELECT u.id FROM users u WHERE u.id IN (SELECT reviewed_by FROM pricing_declarations WHERE service_id=ANY($1::uuid[])) ORDER BY u.id FOR SHARE",[ids]);
     // A concurrent writer may have completed before locks were obtained.
     const locked=await client.query({text:SQL,values:[context.categories[0].id,context.verified_only,
      context.geography.point.latitude,context.geography.point.longitude],query_timeout:5000});
     if(!same(locked.rows,entries.map(e=>({...e.row,declaration:e.declaration}))))throw Error('Source changed while locking.');
    }
    const now=clock();
    Object.assign(batch,{state:rows.length===257?'truncated':'complete',acquired_at:now,query_identity:queryIdentity(context,policy),
     candidates:entries.slice(0,256).map(e=>candidate(e,context,config,now)),has_more:rows.length===257,
     snapshot_digest:digest({version:'pricing-source-snapshot-v1',rows:rows.map(sourceVersion),has_more:rows.length===257})});
   }
   const input={schema_version:'pricing-analysis-input-v1a',context,policy,batch,as_of:clock()},result=analyzeComparablePrices(input);
   const capture=captureV3Schema.parse({capture_version:'pricing-source-capture-v3',analysis_input:input,
    outcome:{kind:'analysis',result,private_manifest:makeReceipt(context,policy,batch,result)},configuration:config,
    acquisition:batch.state==='not_requested'?null:{acquisition_version:'pricing-source-read-v1',
     source_kind:context.environment==='production'?'marketplace_schema':'offline_synthetic_fixture',rows:entries.map(e=>e.row)},
    declarations:entries.map(e=>e.declaration)});
   verifyDeclaredCapture(capture,{context,policy});return {kind:'captured_analysis',capture};
  },
  verify:verifyDeclaredCapture,
  async revalidateConfiguration(scope,client,expected){if(configurationDigest(await registry.resolve(scope,client))!==expected)throw Error('Pricing registry revoked or changed.');},
 });
}
module.exports={SQL,captureV3Schema,declarationRecordSchema,verifyDeclaredCapture,createDeclaredSource,makeReceipt,candidate};
