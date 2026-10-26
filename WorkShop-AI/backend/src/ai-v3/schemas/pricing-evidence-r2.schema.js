'use strict';

// D1-R internal offline contract. The original v1a validators remain unchanged.
const {z}=require('zod');
const {receiptSchema}=require('../../pricing/source-contract');
const {digest,canonicalStringify}=require('../../pricing/primitives');
const {aggregateEvidenceSchema,envelopeSchema,storedEventSchema,analyticalDigest}=require('./pricing-evidence.schema');
const obj=shape=>z.object(shape).strict();
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const MANIFEST_VERSION='pricing-provenance-manifest-v1a-r2';
const EVIDENCE_VERSION='pricing-aggregate-evidence-v1a-r2';
const SOURCE_BINDING_VERSION='pricing-acquisition-to-manifest-v1-r2';
const populationStateSchema=z.enum(['not_acquired','synthetic_fixture','production_unverified']);
const SYNTHETIC_COMMITMENT=digest({version:'synthetic-fixture-label-only-v1',population:'synthetic_fixture'});
function originalReceipt(manifest){
  const {manifest_version,population_provenance_state,receipt_digest,...receipt}=manifest;
  return receipt;
}
const manifestR2Schema=obj({...receiptSchema.shape,manifest_version:z.literal(MANIFEST_VERSION),
  receipt_digest:hash,population_provenance_state:populationStateSchema,
}).superRefine((m,ctx)=>{
  const fail=()=>ctx.addIssue({code:'custom',message:'Invalid r2 pricing provenance manifest.'});
  const receipt=originalReceipt(m),parsed=receiptSchema.safeParse(receipt),c=m.context_snapshot;
  if(!parsed.success||m.receipt_digest!==digest(receipt)||Buffer.byteLength(canonicalStringify(m),'utf8')>48000)fail();
  if(m.kind==='assessment_only'){
    if(m.population_provenance_state!=='not_acquired')fail();
  }else if(c.environment==='synthetic_test'&&c.source_population==='synthetic_fixture'){
    if(m.population_provenance_state!=='synthetic_fixture'||m.source_population_attestation!==SYNTHETIC_COMMITMENT)fail();
  }else if(c.environment==='production'&&c.source_population==='marketplace_public_listings'){
    // Production truncation and any verified-production branch remain disabled.
    if(m.kind!=='complete_cohort'||m.population_provenance_state!=='production_unverified'
      ||m.source_population_attestation!==null||m.assessment_stage!=='cohort')fail();
  }else fail();
});
const aggregateEvidenceR2Schema=obj({...aggregateEvidenceSchema.shape,
  evidence_version:z.literal(EVIDENCE_VERSION),manifest:manifestR2Schema,
  source_binding_version:z.literal(SOURCE_BINDING_VERSION),population_provenance_state:populationStateSchema,
}).superRefine((e,ctx)=>{
  const fail=()=>ctx.addIssue({code:'custom',message:'Inconsistent r2 pricing aggregate identity.'});
  const m=e.manifest,p=m.policy_snapshot.state==='approved'?m.policy_snapshot.value:null;
  if(e.expires_at<=e.observed_at||e.analysis_context_hash!==m.context_snapshot.context_hash
    ||m.context_snapshot.geography!==null&&e.location_authority_revision!==m.context_snapshot.geography.authority_revision
    ||e.policy_version!==(p?.policy_version??null)||e.policy_digest!==(p?.policy_digest??null)
    ||e.manifest_digest!==digest(m)||e.source_snapshot_digest!==m.source_snapshot_digest
    ||(m.kind==='assessment_only')!==(e.source_snapshot_digest===null)
    ||m.source_acquired_at!==null&&m.source_acquired_at>e.observed_at
    ||e.population_provenance_state!==m.population_provenance_state
    ||e.outcome==='ok'&&(m.kind!=='complete_cohort'||m.population_provenance_state!=='synthetic_fixture'))fail();
});
const envelopeR2Schema=obj({...envelopeSchema.shape,evidence:z.array(aggregateEvidenceR2Schema).length(1),
}).superRefine((v,ctx)=>{
  const e=v.evidence[0],r=v.data.result,m=e?.manifest;if(!e)return;
  const same=(a,b)=>canonicalStringify(a)===canonicalStringify(b);
  const c=m.context_snapshot,target=c.comparison;
  const summary={categories:c.categories.map(({id,label})=>({id,label})),geography:c.geography?.summary??null,
    comparison:target?{currency:target.currency,basis:target.basis,scope:target.scope}:null};
  if(e.id!==v.data.insight_ref||e.tool_event_id!==v.tool_event_id||e.owner_scope.task_revision!==v.task_revision
    ||e.observed_at!==v.observed_at||e.expires_at!==v.expires_at||r.computed_at!==v.observed_at||r.expires_at!==v.expires_at
    ||e.outcome!==r.status||e.algorithm_version!==r.algorithm_version||e.policy_version!==r.policy_version
    ||e.policy_digest!==r.policy_digest||e.result_digest!==digest(r)||e.analytical_digest!==analyticalDigest(r)
    ||m.assessment_stage!==r.evaluation_stage||!same(summary,r.context)||r.data_source.population!==c.source_population
    ||m.source_acquired_at!==r.freshness.source_read_at
    ||m.kind==='complete_cohort'&&(r.accounting.counts_state!=='exact'||r.accounting.cohort_state!=='complete'
      ||r.accounting.candidate_count!==m.leaves.length)
    ||m.kind==='truncated_prefix'&&(r.status!=='insufficient_data'||r.accounting.cohort_state!=='truncated')
    ||m.kind==='assessment_only'&&(r.status!=='insufficient_data'||r.accounting.cohort_state!=='not_requested')
    ||m.population_provenance_state==='production_unverified'&&(r.status!=='insufficient_data'||r.statistics!==null
      ||r.data_source.population!=='marketplace_public_listings'||!r.reasons.includes('SOURCE_PROVENANCE_UNVERIFIED'))){
    ctx.addIssue({code:'custom',message:'R2 pricing result and provenance do not agree.'});
  }
});
const storedEventR2Schema=obj({...storedEventSchema.shape,result:envelopeR2Schema.nullable()});
module.exports={MANIFEST_VERSION,EVIDENCE_VERSION,SOURCE_BINDING_VERSION,SYNTHETIC_COMMITMENT,
  manifestR2Schema,aggregateEvidenceR2Schema,envelopeR2Schema,storedEventR2Schema};
