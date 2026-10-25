'use strict';
const {z}=require('zod');
const {analysisInputSchema}=require('../../pricing/schemas');
const {outcomeSchema,acquisitionSchema}=require('../../pricing/source-contract');
const {digest,canonicalStringify}=require('../../pricing/primitives');
const {ownerSchema,envelopeSchema,storedEventSchema,TOOL_NAME,TOOL_VERSION}=require('./pricing-evidence.schema');
const {envelopeR2Schema,storedEventR2Schema}=require('./pricing-evidence-r2.schema');
const {envelopeV3Schema,storedEventV3Schema}=require('./pricing-evidence-v3.schema');
const {captureV3Schema}=require('../../pricing/declared-source-v3');
const obj=shape=>z.object(shape).strict();
const successEnvelopeSchema=z.union([envelopeSchema,envelopeR2Schema,envelopeV3Schema]);
const pricingEventDtoSchema=z.union([storedEventSchema,storedEventR2Schema,storedEventV3Schema]);
const sourceCaptureSchema=z.union([obj({capture_version:z.literal('pricing-source-capture-v1'),analysis_input:analysisInputSchema,
  outcome:outcomeSchema,acquisition:acquisitionSchema.nullable()}),captureV3Schema]);
const storageErrorSchema=obj({code:z.enum(['PRICING_SOURCE_UNAVAILABLE','PRICING_SOURCE_INVALID','PRICING_RESOURCE_LIMIT',
  'PRICING_TIMEOUT','PRICING_INTERRUPTED']),retryable:z.literal(false)});
const storageRecordSchema=obj({storage_version:z.literal('pricing-event-source-record-v1'),owner_scope:ownerSchema,
  outcome:z.enum(['success','error']),envelope:successEnvelopeSchema.nullable(),original_capture:sourceCaptureSchema.nullable(),
  capture_digest:z.string().regex(/^[a-f0-9]{64}$/).nullable(),error:storageErrorSchema.nullable(),
}).superRefine((v,ctx)=>{
  const fail=()=>ctx.addIssue({code:'custom',message:'Invalid private Pricing storage record.'});
  if(v.outcome==='success'){
    if(!v.envelope||!v.original_capture||v.error!==null||v.capture_digest!==digest(v.original_capture)
      ||canonicalStringify(v.owner_scope)!==canonicalStringify(v.envelope.evidence[0].owner_scope)
      ||v.original_capture.outcome.kind!=='analysis'
      ||canonicalStringify(v.original_capture.outcome.result)!==canonicalStringify(v.envelope.data.result))fail();
  }else if(!v.error||v.envelope!==null||v.original_capture!==null||v.capture_digest!==null)fail();
});
// Exact projection selected by the Pricing adapter, not an unbounded SELECT *.
const physicalRowSchema=obj({id:z.string().uuid(),conversation_id:z.string().uuid(),turn_id:z.string().uuid(),
  call_id:z.string().min(1).max(160),tool_name:z.string().min(1).max(80),tool_version:z.string().min(1).max(40),
  task_revision:z.number().int().nonnegative(),arguments:z.record(z.string(),z.unknown()),
  status:z.enum(['processing','completed','failed','interrupted']),result:storageRecordSchema.nullable(),
  error_code:z.string().min(1).max(80).nullable()});
module.exports={sourceCaptureSchema,storageRecordSchema,physicalRowSchema,pricingEventDtoSchema,storageErrorSchema,
  TOOL_NAME,TOOL_VERSION,MAX_RESULT_BYTES:60000,MAX_EVENT_BYTES:65536};
