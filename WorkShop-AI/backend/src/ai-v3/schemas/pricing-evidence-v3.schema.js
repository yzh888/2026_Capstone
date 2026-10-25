'use strict';
const {z}=require('zod');
const {receiptSchema}=require('../../pricing/source-contract');
const {configurationV3Schema,configurationDigest}=require('../../pricing/trusted-configuration');
const {digest}=require('../../pricing/primitives');
const {aggregateEvidenceSchema,envelopeSchema,storedEventSchema,membershipDigest}=require('./pricing-evidence.schema');
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const EVIDENCE_V3='pricing-aggregate-evidence-v3';
const manifestV3Schema=z.object({...receiptSchema.shape,manifest_version:z.literal('pricing-provenance-manifest-v3'),
 receipt_digest:hash,configuration:configurationV3Schema,configuration_digest:hash,declaration_digest:hash,
 population_provenance_state:z.enum(['authorized_provider_listings','synthetic_fixture']),
}).strict().superRefine((m,ctx)=>{
 const {manifest_version,receipt_digest,configuration,configuration_digest,declaration_digest,population_provenance_state,...r}=m;
 const c=r.context_snapshot,p=configuration.policy;
 if(!receiptSchema.safeParse(r).success||digest(r)!==receipt_digest||configurationDigest(configuration)!==configuration_digest
  ||digest(r.policy_snapshot)!==digest({state:'approved',value:p})||p.environment!==c.environment
  ||population_provenance_state!==(c.environment==='production'?'authorized_provider_listings':'synthetic_fixture'))
  ctx.addIssue({code:'custom',message:'Invalid version 3 source authority.'});
});
const aggregateV3Schema=z.object({...aggregateEvidenceSchema.shape,evidence_version:z.literal(EVIDENCE_V3),
 manifest:manifestV3Schema,source_binding_version:z.literal('pricing-acquisition-to-manifest-v3')}).strict();
const envelopeV3Schema=z.object({...envelopeSchema.shape,evidence:z.array(aggregateV3Schema).length(1)}).strict().superRefine((v,ctx)=>{
 const e=v.evidence[0],m=e.manifest;
 // Reuse all original envelope cross-field checks through a validation-only
 // projection. Old readers still reject the stored v3 version.
 const manifest={manifest_version:'pricing-provenance-manifest-v1a',kind:m.kind,context_snapshot:m.context_snapshot,
  policy_snapshot:m.policy_snapshot,query_version:m.query_version,query_identity:m.query_identity,
  source_acquired_at:m.source_acquired_at,leaves:m.leaves,membership_digest:m.membership_digest,
  source_population_attestation:m.kind==='assessment_only'?null:m.configuration_digest,
  assessment_stage:m.assessment_stage,has_more:m.has_more};
 if(m.kind!=='assessment_only')manifest.membership_digest=membershipDigest(manifest);
 const legacy={...e,evidence_version:'pricing-aggregate-evidence-v1a',manifest,manifest_digest:digest(manifest),
  source_binding_version:'pricing-acquisition-to-manifest-v1'};
 if(e.manifest_digest!==digest(m)||e.source_snapshot_digest!==m.source_snapshot_digest
  ||!envelopeSchema.safeParse({...v,evidence:[legacy]}).success)
  ctx.addIssue({code:'custom',message:'Version 3 envelope and source disagree.'});
});
const storedEventV3Schema=z.object({...storedEventSchema.shape,result:envelopeV3Schema.nullable()}).strict();
module.exports={EVIDENCE_V3,manifestV3Schema,envelopeV3Schema,storedEventV3Schema};
