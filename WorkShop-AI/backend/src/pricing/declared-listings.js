'use strict';
const {z}=require('zod');
const {PUBLIC_LISTING_SQL}=require('./pricing.repository');
const {validateAcquisition,sourceVersion,boundedCall}=require('./source-contract');
const {contextSchema,policySlotSchema,OBSERVATION_REASONS,observationSchema}=require('./schemas');
const {analyzeComparablePrices}=require('./analysis');
const {digest,canonicalStringify,priceValueDigest}=require('./primitives');
const {currentDeclaration}=require('./declaration.repository');
const {declarationSchema}=require('./declaration-contract');
const equal=(a,b)=>canonicalStringify(a)===canonicalStringify(b);
const configurationSchema=z.object({policy:policySlotSchema,
  allowed_provenance:z.array(z.enum(['provider_declared','independently_verified'])).max(2),
  packages:z.array(declarationSchema).max(256)}).strict();
const PENDING_CONFIGURATION=Object.freeze({policy:{state:'missing'},allowed_provenance:[],packages:[]});
const DECLARED_LISTING_SQL=`WITH eligible AS (${PUBLIC_LISTING_SQL})
  SELECT e.*, CASE WHEN d.id IS NULL THEN NULL ELSE jsonb_build_object(
    'details',d.details,'declared_amount_minor',d.amount_minor::text,'declared_currency',d.currency,
    'declared_category_id',d.category_id,'declared_revision',d.source_revision,
    'confirmed_at',to_char(d.confirmed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'review_status',d.review_status) END AS declaration
  FROM eligible e LEFT JOIN pricing_declarations d ON d.service_id=e.service_id
    AND d.confirmed_by=e.provider_user_id ORDER BY e.service_id`;
async function readDeclaredCohort(context,client,runtime){
  const g=context.geography?.point;if(!g||context.categories.length!==1)throw Error('Trusted category and location required.');
  const raw=await boundedCall(()=>client.query({text:DECLARED_LISTING_SQL,
    values:[context.categories[0].id,context.verified_only,g.latitude,g.longitude],query_timeout:5000}),runtime);
  const rows=raw.rows.map(({declaration,...row})=>row);
  // Validate ordering, eligibility, exact Haversine coverage and overflow using
  // the accepted reader; metadata never selects a convenient partial cohort.
  const production=structuredClone(context);production.environment='production';production.source_population='marketplace_public_listings';
  const valid=validateAcquisition({acquisition_version:'pricing-source-read-v1',source_kind:'marketplace_schema',rows},production,'marketplace_schema');
  return valid.map((row,i)=>({row,declaration:raw.rows[i].declaration}));
}
function normalized(entry,context,configuration,now){
  const {row,declaration}=entry,version=sourceVersion(row);
  const current=declaration&&currentDeclaration({...declaration,amount_minor:row.price_minor,currency:row.currency,
    category_id:row.category_id,source_revision:row.service_revision});
  const provenance=declaration?.review_status==='verified'?'independently_verified':'provider_declared';
  const reasons=[];
  if(!current)reasons.push('UNKNOWN_PRICING_BASIS','UNKNOWN_SCOPE','UNKNOWN_PRICE_FRESHNESS');
  if(declaration?.review_status==='rejected'||!configuration.allowed_provenance.includes(provenance))reasons.push('SOURCE_PROVENANCE_UNVERIFIED');
  if(current&&!configuration.packages.some(p=>equal(p,current)))reasons.push('UNKNOWN_SCOPE');
  if(!current||reasons.length)return {candidate:{kind:'rejected_source',service_id:row.service_id,provider_id:row.provider_id,
    source_record_version:version,reasons:OBSERVATION_REASONS.filter(r=>reasons.includes(r))},fact:null};
  const o={observation_version:'pricing-observation-v1a',service_id:row.service_id,provider_id:row.provider_id,
    category_id:row.category_id,amount_minor:row.price_minor,currency:current.currency,basis:current.basis,scope:current.scope,
    eligibility:{service_active:row.service_active,category_active:row.category_active,account_active:row.account_active,
      has_provider_role:row.has_provider_role,provider_operational:row.provider_operational,verification_status:row.verification_status},
    coverage:{matching_area_ids:row.areas.filter(a=>a.covered).map(a=>a.id).sort(),covering_area_found:true,
      coordinates_verified:true,source_versions_digest:digest({version:'published-areas-v1',areas:row.areas})},
    provenance:{basis:'provider_listing',population:context.source_population,source_record_version:version,
      metadata_binding:digest(declaration),source_updated_at:row.service_updated_at,retrieved_at:now,
      price_verified_at:declaration.confirmed_at,verified_value_digest:null}};
  o.provenance.verified_value_digest=priceValueDigest(o);
  return {candidate:{kind:'normalized',observation:observationSchema.parse(o)},fact:{service_id:row.service_id,
    amount_minor:row.price_minor,currency:row.currency,origin:provenance,confirmed_at:declaration.confirmed_at}};
}
function createDeclaredPricingService({clock,contextProvider,policyRegistry,read=readDeclaredCohort}){
  return {async analyze(scope,client,runtime){
    const context=contextSchema.parse(await contextProvider.resolve(scope,client));
    const config=configurationSchema.parse(await policyRegistry.resolve(scope,client)??PENDING_CONFIGURATION);
    const base={schema_version:'pricing-analysis-input-v1a',context,policy:config.policy,
      batch:{batch_version:'pricing-cohort-v1a',state:'not_requested',acquired_at:null,population:context.source_population,
        query_identity:null,candidates:[],has_more:false,known_geography_exclusions:null,snapshot_digest:null},as_of:clock()};
    // The accepted analyzer determines whether policy/context permits acquisition.
    let preflight;
    try{preflight=analyzeComparablePrices(base);}catch(error){
      if(error.code!=='PRICING_INPUT_INVALID'||!error.issues?.every(i=>i.path.join('.')==='batch.state'))throw error;
    }
    if(preflight)return {result:preflight,facts:[],origin:'provider_listing',claim:'not_paid_job_market_average'};
    const entries=await read(context,client,{...runtime,clock}),now=clock();
    const normalizedRows=entries.slice(0,256).map(e=>normalized(e,context,config,now));
    const input={...base,as_of:now,batch:{...base.batch,state:entries.length===257?'truncated':'complete',
      acquired_at:now,query_identity:digest({version:'declared-public-listings-v1',context,configuration:config}),
      candidates:normalizedRows.map(v=>v.candidate),has_more:entries.length===257,
      snapshot_digest:digest(entries)}};
    const result=analyzeComparablePrices(input);
    return {result,facts:normalizedRows.filter(v=>v.fact).slice(0,20).map(v=>v.fact),origin:'provider_listing',
      claim:'not_paid_job_market_average',private_capture:input};
  }};
}
module.exports={configurationSchema,PENDING_CONFIGURATION,DECLARED_LISTING_SQL,readDeclaredCohort,normalized,createDeclaredPricingService};
