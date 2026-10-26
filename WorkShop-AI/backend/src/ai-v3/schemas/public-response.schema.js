const {z}=require('zod');
const {publicLocationAuthoritySchema}=require('./location-authority.schema');
const {phase3ResponseSchema}=require('./api.schemas');
const {caveatCodes,PHASE4_DECISION_VERSION}=require('./recommendation-decision.schema');
const {timestampSchema,timezoneSchema}=require('./task-state.schema');
const uuid=z.string().uuid(),text=z.string().max(6000),evidenceIds=z.array(uuid).max(160);
const caveatSchema=z.object({code:z.enum(caveatCodes),message:z.string().max(500)}).strict();
const publicCardSchema=z.object({
  provider_id:uuid,service_id:uuid,rank:z.number().int().min(1).max(5),business_name:text,
  experience_years:z.number().int().min(0).max(100),verification_status:z.enum(['unverified','pending','verified']),
  rating:z.object({average:z.number().min(0).max(5).nullable(),count:z.number().int().nonnegative(),
    label:z.enum(['No ratings yet','Aggregate listing rating'])}).strict(),
  service:z.object({title:text,
    // Provider-reported listing text, optional for previously saved responses.
    description:z.string().min(1).max(6000).refine(value=>value.trim().length>0).optional(),
    category:z.object({id:uuid,name:text,slug:text}).strict(),
    reference_price:z.object({minor:z.string().regex(/^\d+$/).max(19),currency:z.string().regex(/^[A-Z]{3}$/),semantics:z.literal('reference')}).strict()}).strict(),
  coverage:z.object({city:text,district:text.nullable(),country_code:z.string().regex(/^[A-Z]{2}$/),distance_km:z.number().finite().nonnegative(),
    radius_km:z.number().positive(),coverage:z.literal(true),distance_basis:z.literal('service_area_centre'),location_precision:z.enum(['user_point','area_centre'])}).strict(),
  availability:z.object({starts_at:timestampSchema,ends_at:timestampSchema,timezone:timezoneSchema,
    published_overlap_minutes:z.number().int().nonnegative(),free_overlap_minutes:z.number().int().nonnegative(),
    status:z.enum(['published_overlap','no_overlap','unknown']),reservation_guaranteed:z.literal(false)}).strict().nullable(),
  rationales:z.array(z.object({need_id:z.string().min(1).max(80),relation:z.enum(['supports_need','possible_fit','tradeoff','insufficient_evidence']),
    evidence_ids:z.array(uuid).min(1).max(8),text:z.string().max(6000),
    // Optional additive template parameters; older stored responses carry only text.
    facts:z.array(z.object({path:z.string().min(1).max(80),value:z.string().max(500)}).strict()).min(1).max(8).optional(),
    need_description:z.string().min(1).max(500).optional()}).strict()).min(1).max(5),
  caveats:z.array(caveatSchema).max(10),evidence_ids:evidenceIds,
  observed_at:timestampSchema,expires_at:timestampSchema,
}).strict();
const groundedResponseSchema=z.object({status:z.enum(['recommendations','no_match']),clarification:z.null(),
  recommendations:z.array(publicCardSchema).max(5),
  message:z.enum(['Grounded provider options for your task. Reference prices require a quote.',
    'No eligible match was found under the current confirmed constraints.']),
  next_action:z.enum(['contact_provider','manual_search']),task_revision:z.number().int().nonnegative(),
  coverage:z.object({basis:z.literal('eligible_database_subset'),search_complete:z.boolean()}).strict(),
  caveats:z.array(caveatSchema).max(10),
  metadata:z.object({prompt_version:z.string().max(80).nullable(),schema_version:z.literal(PHASE4_DECISION_VERSION),location_authority:publicLocationAuthoritySchema.optional()}).strict(),
}).strict().superRefine((v,ctx)=>{
  const recommended=v.status==='recommendations';
  if(v.metadata.location_authority&&v.metadata.location_authority.status!=='active')ctx.addIssue({code:'custom',message:'Grounded response requires active location authority.'});
  if(recommended!==Boolean(v.recommendations.length)||v.next_action!==(recommended?'contact_provider':'manual_search'))ctx.addIssue({code:'custom',message:'Invalid grounded response.'});
  const pairs=v.recommendations.map(r=>r.provider_id+':'+r.service_id);
  if(new Set(pairs).size!==pairs.length||v.recommendations.some((r,index)=>r.rank!==index+1))ctx.addIssue({code:'custom',message:'Invalid ordered selections.'});
});
const publicResponseSchema=z.union([phase3ResponseSchema,groundedResponseSchema]);
module.exports={publicResponseSchema,groundedResponseSchema,publicCardSchema,caveatSchema};
