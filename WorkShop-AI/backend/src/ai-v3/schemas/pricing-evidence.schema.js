'use strict';

const {z}=require('zod');
const {contextSchema,policySlotSchema,instantSchema,analysisResultSchema}=require('../../pricing/schemas');
const {taskStateSchema}=require('./task-state.schema');
const {digest,canonicalStringify}=require('../../pricing/primitives');
const {queryIdentity}=require('../../pricing/source-contract');
const obj=shape=>z.object(shape).strict();
const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const revision=z.number().int().min(0).max(2147483647);
const TOOL_NAME='get_market_price_insights',TOOL_VERSION='ai-pricing-v1a-tools-v1';
const ownerSchema=obj({user_id:uuid,conversation_id:uuid,turn_id:uuid,task_revision:revision});
const internalArgumentsSchema=obj({task_revision:revision,analysis_context_hash:hash});
const authoritySchema=obj({owner_scope:ownerSchema,state:taskStateSchema,context:contextSchema,
  policy:policySlotSchema,deadline_at:instantSchema,client_capability:z.literal('pricing-analysis-v1a')})
  .refine(v=>v.owner_scope.task_revision===v.state.metadata.revision
    && (v.context.geography===null
      ||v.context.geography.authority_revision===v.state.metadata.location_authority.revision));
const leafSchema=obj({service_id:uuid,source_leaf_digest:hash});
const membershipDigest=m=>digest({leaves:m.leaves,has_more:m.has_more,
  source_population_attestation:m.source_population_attestation});
const manifestSchema=obj({
  manifest_version:z.literal('pricing-provenance-manifest-v1a'),
  kind:z.enum(['assessment_only','complete_cohort','truncated_prefix']),
  context_snapshot:contextSchema,policy_snapshot:policySlotSchema,
  query_version:z.literal('public-listing-cohort-v1'),query_identity:hash.nullable(),
  source_acquired_at:instantSchema.nullable(),leaves:z.array(leafSchema).max(256),
  membership_digest:hash.nullable(),source_population_attestation:hash.nullable(),
  assessment_stage:z.enum(['policy','context','cohort','statistics']),has_more:z.boolean(),
}).superRefine((v,ctx)=>{
  const fail=()=>ctx.addIssue({code:'custom',message:'Invalid pricing provenance manifest.'});
  if(v.leaves.some((leaf,i)=>i>0&&v.leaves[i-1].service_id>=leaf.service_id))fail();
  if(Buffer.byteLength(canonicalStringify(v),'utf8')>48000)fail();
  if(v.kind==='assessment_only'){
    if(v.leaves.length||v.query_identity!==null||v.source_acquired_at!==null||v.membership_digest!==null
      ||v.source_population_attestation!==null||v.has_more||!['policy','context'].includes(v.assessment_stage))fail();
  }else{
    if(v.query_identity===null||v.source_acquired_at===null||v.membership_digest!==membershipDigest(v)
      ||v.query_identity!==queryIdentity(v.context_snapshot,v.policy_snapshot)
      ||!['cohort','statistics'].includes(v.assessment_stage)||v.has_more!==(v.kind==='truncated_prefix'))fail();
    if(v.kind==='complete_cohort'&&v.source_population_attestation===null)fail();
    if(v.kind==='truncated_prefix'&&(v.leaves.length!==256||v.assessment_stage!=='cohort'))fail();
  }
});
function analyticalDigest(result){
  const {computed_at,expires_at,freshness,...rest}=result;
  const {source_read_at,...verified}=freshness;
  return digest({...rest,freshness:verified});
}
const aggregateEvidenceSchema=obj({
  id:uuid,kind:z.literal('pricing_aggregate'),evidence_version:z.literal('pricing-aggregate-evidence-v1a'),
  tool_event_id:uuid,tool_name:z.literal(TOOL_NAME),tool_version:z.literal(TOOL_VERSION),owner_scope:ownerSchema,
  location_authority_revision:revision,query_context_hash:hash,analysis_context_hash:hash,
  algorithm_version:z.literal('provider-balanced-listing-v1'),policy_version:z.string().min(1).max(80).nullable(),
  policy_digest:hash.nullable(),outcome:z.enum(['ok','insufficient_data']),
  result_digest:hash,analytical_digest:hash,manifest_digest:hash,manifest:manifestSchema,
  // D1-required source snapshot binding, separate from the unchanged Phase 1 manifest.
  source_binding_version:z.literal('pricing-acquisition-to-manifest-v1'),source_snapshot_digest:hash.nullable(),
  observed_at:instantSchema,expires_at:instantSchema,
}).superRefine((v,ctx)=>{
  const fail=()=>ctx.addIssue({code:'custom',message:'Inconsistent pricing aggregate identity.'});
  const m=v.manifest,p=m.policy_snapshot.state==='approved'?m.policy_snapshot.value:null;
  if(v.expires_at<=v.observed_at||v.analysis_context_hash!==m.context_snapshot.context_hash
    ||m.context_snapshot.geography!==null&&v.location_authority_revision!==m.context_snapshot.geography.authority_revision
    ||v.policy_version!==(p?.policy_version??null)||v.policy_digest!==(p?.policy_digest??null)
    ||v.manifest_digest!==digest(m)||(m.kind==='assessment_only')!==(v.source_snapshot_digest===null)
    ||m.source_acquired_at!==null&&m.source_acquired_at>v.observed_at
    ||v.outcome==='ok'&&m.kind!=='complete_cohort')fail();
});
const envelopeSchema=obj({
  tool_event_id:uuid,tool_name:z.literal(TOOL_NAME),tool_version:z.literal(TOOL_VERSION),status:z.literal('ok'),
  task_revision:revision,observed_at:instantSchema,expires_at:instantSchema,
  data:obj({schema_version:z.literal('pricing-tool-data-v1a'),insight_ref:uuid,result:analysisResultSchema}),
  evidence:z.array(aggregateEvidenceSchema).length(1),error:z.null(),
}).superRefine((v,ctx)=>{
  const e=v.evidence[0],r=v.data.result,m=e?.manifest;
  if(!e)return;
  const same=(a,b)=>canonicalStringify(a)===canonicalStringify(b);
  const c=m.context_snapshot,target=c.comparison;
  const summary={categories:c.categories.map(({id,label})=>({id,label})),geography:c.geography?.summary??null,
    comparison:target?{currency:target.currency,basis:target.basis,scope:target.scope}:null};
  const bad=e.id!==v.data.insight_ref||e.tool_event_id!==v.tool_event_id||e.owner_scope.task_revision!==v.task_revision
    ||e.observed_at!==v.observed_at||e.expires_at!==v.expires_at||r.computed_at!==v.observed_at||r.expires_at!==v.expires_at
    ||e.outcome!==r.status||e.algorithm_version!==r.algorithm_version||e.policy_version!==r.policy_version
    ||e.policy_digest!==r.policy_digest||e.result_digest!==digest(r)||e.analytical_digest!==analyticalDigest(r)
    ||m.assessment_stage!==r.evaluation_stage||!same(summary,r.context)||r.data_source.population!==c.source_population
    ||m.source_acquired_at!==r.freshness.source_read_at
    ||m.kind==='complete_cohort'&&(r.accounting.counts_state!=='exact'||r.accounting.candidate_count!==m.leaves.length)
    ||m.kind==='truncated_prefix'&&(r.status!=='insufficient_data'||r.accounting.cohort_state!=='truncated')
    ||m.kind==='assessment_only'&&(r.status!=='insufficient_data'||r.accounting.cohort_state!=='not_requested');
  if(bad)ctx.addIssue({code:'custom',message:'Pricing result and evidence do not agree.'});
});
const storedEventSchema=obj({id:uuid,conversation_id:uuid,turn_id:uuid,call_id:z.string().min(1).max(160),
  tool_name:z.literal(TOOL_NAME),tool_version:z.literal(TOOL_VERSION),task_revision:revision,
  arguments:internalArgumentsSchema,status:z.enum(['processing','completed','failed','interrupted']),result:envelopeSchema.nullable()});
const modelObservationSchema=obj({tool_name:z.literal(TOOL_NAME),tool_version:z.literal(TOOL_VERSION),status:z.literal('ok'),
  task_revision:revision,insight_ref:uuid,result:analysisResultSchema,
  action:z.literal('select_observed_insight_or_continue_task'),repeat_acquisition_allowed:z.literal(false)});
class PricingEvidenceError extends Error{
  constructor(code='PRICING_EVIDENCE_INVALID'){super('Pricing evidence could not be verified.');this.code=code;}
}
function boundedParse(schema,value,maxBytes){
  try{
    if(Buffer.byteLength(canonicalStringify(value),'utf8')>maxBytes)throw new PricingEvidenceError('PRICING_RESOURCE_LIMIT');
    return schema.parse(value);
  }catch(error){if(error instanceof PricingEvidenceError)throw error;throw new PricingEvidenceError();}
}
module.exports={TOOL_NAME,TOOL_VERSION,ownerSchema,internalArgumentsSchema,authoritySchema,manifestSchema,
  aggregateEvidenceSchema,envelopeSchema,storedEventSchema,modelObservationSchema,membershipDigest,analyticalDigest,
  PricingEvidenceError,boundedParse};
