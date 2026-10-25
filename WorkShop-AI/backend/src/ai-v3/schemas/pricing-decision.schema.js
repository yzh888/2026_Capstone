'use strict';
const {z}=require('zod');
const {analysisResultSchema,instantSchema}=require('../../pricing/schemas');
const {ownerSchema}=require('./pricing-evidence.schema');
const obj=shape=>z.object(shape).strict();
const pricingDecisionSchema=obj({schema_version:z.literal('ai-v3-pricing-decision-v1a'),
  status:z.literal('pricing_analysis'),insight_ref:z.string().uuid()});
const verifiedPricingSchema=obj({validation_version:z.literal('pricing-finalization-verified-v1'),
  owner_scope:ownerSchema,insight_ref:z.string().uuid(),
  evidence_version:z.enum(['pricing-aggregate-evidence-v1a','pricing-aggregate-evidence-v1a-r2','pricing-aggregate-evidence-v3']),
  location_authority_revision:z.number().int().nonnegative(),result:analysisResultSchema,
  fresh_computed_at:instantSchema,fresh_source_read_at:instantSchema.nullable(),validated_at:instantSchema,
}).refine(v=>v.result.computed_at<=v.validated_at&&v.validated_at<v.result.expires_at
  &&v.result.computed_at<=v.fresh_computed_at&&v.fresh_computed_at<=v.validated_at
  &&(v.fresh_source_read_at===null||v.fresh_source_read_at<=v.fresh_computed_at)
  &&(v.result.status!=='ok'||v.result.data_source.population==='synthetic_fixture'||v.evidence_version==='pricing-aggregate-evidence-v3'));
module.exports={pricingDecisionSchema,verifiedPricingSchema};
