'use strict';

const { z } = require('zod');
const { responsesSchema } = require('../schemas/decision.schema');
const { contextSchema, ANALYSIS_REASONS } = require('../../pricing/schemas');
const { digest } = require('../../pricing/primitives');
const TOOL_NAME = 'get_market_price_insights';
const TOOL_VERSION = 'ai-pricing-v1a-tools-v1';
const CAPABILITY = 'pricing-analysis-v1a';
const modelArguments = z.object({}).strict();
const uuid = z.string().uuid();
const ownerSchema = z.object({user_id:uuid,conversation_id:uuid,turn_id:uuid}).strict();
const admissionSchema = ownerSchema.extend({
  environment:z.enum(['production','offline_mock']),
  accepted_capability:z.literal(CAPABILITY).nullable(), offline_rollout_enabled:z.boolean(),
}).strict();
const contextBindingSchema = z.object({context:contextSchema,binding_ref:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
const CODES = Object.freeze(['UNKNOWN_TOOL','INVALID_TOOL_ARGUMENTS','PRICING_DISABLED','CLIENT_CAPABILITY_REQUIRED',
  'TURN_NOT_ACTIVE','AUTHENTICATION_REQUIRED','ACCOUNT_INACTIVE','FORBIDDEN','STALE_TASK_REVISION',
  'TASK_INFORMATION_REQUIRED','TASK_CONTEXT_MISMATCH','INVALID_REFERENCE','TOOL_CALL_CONFLICT',
  'TOOL_CALL_IN_PROGRESS','TOOL_CALL_LIMIT','PRICING_ALREADY_EVALUATED',
  'PRICING_SOURCE_UNAVAILABLE','PRICING_SOURCE_INVALID','PRICING_RESOURCE_LIMIT','PRICING_TIMEOUT']);
const observationSchema = z.object({
  schema_version:z.literal('pricing-tool-stage-v1'),tool_name:z.literal(TOOL_NAME),tool_version:z.literal(TOOL_VERSION),
  status:z.enum(['analysis','unavailable','rejected']),analysis_status:z.enum(['ok','insufficient_data']).nullable(),
  execution_scope:z.literal('offline_staging_only'),
  source_population:z.enum(['synthetic_fixture','marketplace_public_listings']).nullable(),
  reasons:z.array(z.enum(ANALYSIS_REASONS)).max(24),error_code:z.enum(CODES).nullable(),
  retryable:z.literal(false),authoritative:z.literal(false),public_response_available:z.literal(false),statistics:z.null(),
}).strict().superRefine((v,ctx)=>{
  if (v.status==='analysis' ? v.analysis_status===null || v.error_code!==null || v.source_population===null
    || (v.analysis_status==='ok' ? v.reasons.length!==0 : v.reasons.length===0)
    : v.analysis_status!==null || v.error_code===null || v.reasons.length!==0 || v.source_population!==null) {
    ctx.addIssue({code:'custom',message:'Invalid staging classification.'});
  }
});
function observation(status, {result=null,code=null}={}) {
  return observationSchema.parse({schema_version:'pricing-tool-stage-v1',tool_name:TOOL_NAME,tool_version:TOOL_VERSION,
    status,analysis_status:result?.status??null,reasons:result?.reasons??[],error_code:code,
    execution_scope:'offline_staging_only',source_population:result?.data_source.population??null,
    retryable:false,authoritative:false,public_response_available:false,statistics:null});
}
class PricingStageError extends Error {
  constructor(code){super('Pricing staging request could not complete.');this.code=code;}
}
function errorCode(error) {
  return CODES.includes(error?.code)?error.code
    : error?.name==='ZodError'?'PRICING_SOURCE_INVALID':'PRICING_SOURCE_UNAVAILABLE';
}
// Consistency commitment, never a signed token or independent authority grant.
function bindingRef({scope,state,context}) {
  return digest({version:'pricing-owned-stage-binding-v1',owner:{user_id:scope.user_id,
    conversation_id:scope.conversation_id,turn_id:scope.turn_id},task_revision:scope.task_revision,
    task_state_hash:digest(state),location_authority_revision:state.metadata.location_authority.revision,
    analysis_context_hash:context.context_hash,capability:CAPABILITY});
}
function pricingNativeTool() {
  return {type:'function',name:TOOL_NAME,strict:true,
    description:'OFFLINE STAGING ONLY. Request a listing assessment for the current authorized context. No arguments. This staging observation provides no authoritative insight selector or public pricing answer.',
    parameters:responsesSchema(modelArguments)};
}
module.exports={TOOL_NAME,TOOL_VERSION,CAPABILITY,modelArguments,ownerSchema,admissionSchema,
  contextBindingSchema,observationSchema,observation,PricingStageError,errorCode,bindingRef,pricingNativeTool};
