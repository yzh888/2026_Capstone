const { z } = require('zod');
const { decisionSchema } = require('./decision.schema');
const caveatCodes = ['reference_price_only','quote_required','availability_not_reserved','availability_unknown',
  'approximate_location','distance_to_area_centre','capability_provider_reported','no_reviews','incomplete_candidate_set','facts_changed'];
const rationaleSchema = z.object({ need_id: z.string().min(1).max(80),
  relation: z.enum(['supports_need','possible_fit','tradeoff','insufficient_evidence']),
  evidence_ids: z.array(z.string().uuid()).min(1).max(8).refine(ids=>new Set(ids).size===ids.length,'Duplicate citations.'),
}).strict();
const recommendationSelectionSchema = z.object({ provider_id:z.string().uuid(),service_id:z.string().uuid(),
  rationales:z.array(rationaleSchema).min(1).max(5),
  caveat_codes:z.array(z.enum(caveatCodes)).max(10).refine(codes=>new Set(codes).size===codes.length,'Duplicate caveats.'),
}).strict();
const recommendationDecisionSchema=z.object({
  status:z.enum(['clarification','out_of_scope','unavailable','no_match','recommendations']),
  clarification:decisionSchema.shape.clarification,
  recommendations:z.array(recommendationSelectionSchema).max(5),
}).strict().superRefine((v,ctx)=>{
  const issue=message=>ctx.addIssue({code:'custom',message});
  if(v.status==='recommendations'){
    if(!v.recommendations.length||v.clarification!==null)issue('Recommendations require selections only.');
    if(new Set(v.recommendations.map(r=>r.provider_id+':'+r.service_id)).size!==v.recommendations.length)issue('Duplicate pair.');
    if(v.recommendations.some(r=>!r.rationales.some(reason=>['supports_need','possible_fit'].includes(reason.relation))))issue('A fit rationale is required.');
  }else{
    if(v.recommendations.length)issue('Non-recommendation status cannot contain selections.');
    if(v.status==='no_match'){if(v.clarification!==null)issue('No-match cannot contain clarification.');}
    else if(!decisionSchema.safeParse({status:v.status,clarification:v.clarification}).success)issue('Invalid existing decision.');
  }
});
const PHASE4_DECISION_VERSION='ai-v3-phase4-decision-v1';
module.exports={recommendationDecisionSchema,recommendationSelectionSchema,rationaleSchema,caveatCodes,PHASE4_DECISION_VERSION};
