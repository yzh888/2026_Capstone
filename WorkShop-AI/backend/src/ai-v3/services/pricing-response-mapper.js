'use strict';
const {z}=require('zod');
const {analysisResultSchema,minorSchema,instantSchema,ANALYSIS_REASONS,LIMITATIONS}=require('../../pricing/schemas');
const {formatMinor}=require('../../pricing/primitives');
const {readVerifiedPricing,freeze}=require('./pricing-grounding.service');
const {PricingEvidenceError,boundedParse}=require('../schemas/pricing-evidence.schema');
const obj=shape=>z.object(shape).strict();
const REASONS=Object.freeze({
  POLICY_NOT_APPROVED:'An approved listing-comparison policy is not available, so no price reference has been calculated.',
  POLICY_NOT_EFFECTIVE:'The listing-comparison policy is not currently effective.',
  POLICY_ENVIRONMENT_MISMATCH:'The data source and analysis policy do not match.',
  POLICY_EXCEEDS_RESOURCE_LIMIT:'The approved comparison requirements exceed this bounded analysis.',
  AMBIGUOUS_SERVICE_CONTEXT:'Different requested service categories cannot be combined into one price reference.',
  COMPARISON_CONTEXT_UNVERIFIED:'A comparable job scope, pricing basis and quantity have not been established.',
  GEOGRAPHIC_CONTEXT_UNRESOLVED:'The confirmed location does not have enough geographic detail for this comparison.',
  UNSUPPORTED_CURRENCY:'A supported currency and its minor-unit convention have not been established.',
  UNSUPPORTED_PRICING_BASIS:'Starting prices or an unsupported pricing basis cannot establish this service-price reference.',
  COHORT_TRUNCATED:'The eligible listing set exceeded the analysis limit; a partial set was not used for a reference range.',
  SOURCE_PROVENANCE_UNVERIFIED:'Genuine marketplace listing provenance could not be verified.',
  UNRESOLVED_COMPARABILITY:'Some potentially relevant listings lack verified comparable units or job scope.',
  UNKNOWN_PRICE_FRESHNESS:'The dates when the relevant prices were verified are unavailable.',
  NO_COMPARABLE_SAMPLES:'No fully comparable eligible listing observations support a price reference.',
  INSUFFICIENT_SAMPLES:'Too few comparable listing observations support a price reference.',
  INSUFFICIENT_PROVIDERS:'Too few distinct provider profiles support a provider-balanced price reference.',
});
const LIMITATION_TEXT=Object.freeze({
  LISTING_REFERENCE_NOT_JOB_QUOTE:'Published listing prices are references; request a provider quote for the actual work.',
  NOT_PAID_MARKET_DATA:'These are published offers, not observed paid job prices.',
  ELIGIBLE_DATABASE_SUBSET_ONLY:'This covers the declared eligible marketplace subset, not the whole local market.',
  PROVIDER_PROFILE_COUNT_NOT_STATISTICAL_INDEPENDENCE:'The provider count identifies distinct profiles; independent ownership has not been established.',
  PROVIDER_BALANCED_STATISTICS:'Each provider contributes the median of its comparable listings.',
  COVERAGE_IS_PROVIDER_REPORTED:'Geographic relevance uses published provider service-area coverage.',
  APPROXIMATE_LOCATION:'Comparison uses an approximate area centre.',
  GEOGRAPHIC_RECORDS_EXCLUDED:'Records without evidenced geographic coverage are excluded.',
  INCOMPARABLE_RECORDS_EXCLUDED:'Known non-comparable or invalid observations are excluded.',
  DISPLAY_ROUNDED_TO_MINOR_UNIT:'Displayed statistics are rounded to the nearest minor unit, ties to even.',
  NO_DEMAND_OR_TIME_ADJUSTMENT:'No demand, time surcharge or historical trend adjustment is included.',
  SYNTHETIC_DEMONSTRATION_ONLY:'Synthetic demonstration only; these values are not real-market evidence.',
});
function message(p){
  const prefix=p.data_source.population==='synthetic_fixture'?'Synthetic demonstration only. ':'';
  if(p.outcome==='insufficient_data')return prefix+REASONS[p.reasons[0]]+' No numerical price range is available.';
  const c=p.context.comparison,s=p.statistics;
  if(!c||!s)return '';
  const {code,fraction_digits:e}=c.currency;
  const unit={job:'job',hour:'hour',item:'item',square_metre:'square metre'}[c.basis.unit];
  const money=value=>code+' '+formatMinor(value,e);
  return prefix+`Comparable published listing reference: provider-balanced median ${money(s.median_minor)} for ${c.basis.quantity} ${unit}, with an empirical middle-half provider interval of ${money(s.lower_minor)}–${money(s.upper_minor)}. Based on ${p.accounting.sample_count} listings from ${p.accounting.independent_provider_count} provider profiles serving the confirmed location. This is not a final job quote or a paid-market average.`;
}
const publicStatisticsSchema=obj({median_minor:minorSchema,lower_minor:minorSchema,upper_minor:minorSchema,
  interval_label:z.literal('empirical middle-half provider interval')}).refine(v=>BigInt(v.lower_minor)<=BigInt(v.median_minor)&&BigInt(v.median_minor)<=BigInt(v.upper_minor));
const s=analysisResultSchema.shape;
function insightSchema(allowProduction=false){return obj({schema_version:z.literal('pricing-insight-public-v1a'),outcome:s.status,
  context:s.context,data_source:s.data_source,accounting:s.accounting,freshness:s.freshness,statistics:publicStatisticsSchema.nullable(),
  reasons:s.reasons,limitations:z.array(obj({code:z.enum(LIMITATIONS),message:z.string().min(1).max(300)})).min(1).max(16),
  method:obj({algorithm_version:s.algorithm_version,median_method:s.median_method,quantile_method:s.quantile_method,
    rounding_method:s.rounding_method,policy_version:s.policy_version}),computed_at:instantSchema,expires_at:instantSchema,
}).superRefine((p,ctx)=>{
  const ok=p.outcome==='ok',codes=p.limitations.map(l=>l.code),r=p.accounting;
  if(ok!==(p.statistics!==null)||ok!==(p.reasons.length===0)||p.expires_at<=p.computed_at
    ||p.limitations.some(l=>l.message!==LIMITATION_TEXT[l.code])||new Set(codes).size!==codes.length
    ||codes.some((c,i)=>i&&LIMITATIONS.indexOf(codes[i-1])>=LIMITATIONS.indexOf(c))
    ||['LISTING_REFERENCE_NOT_JOB_QUOTE','NOT_PAID_MARKET_DATA','ELIGIBLE_DATABASE_SUBSET_ONLY',
      'PROVIDER_PROFILE_COUNT_NOT_STATISTICAL_INDEPENDENCE','PROVIDER_BALANCED_STATISTICS'].some(c=>!codes.includes(c))
    ||(p.data_source.population==='synthetic_fixture')!==codes.includes('SYNTHETIC_DEMONSTRATION_ONLY')
    ||ok&&(!allowProduction&&p.data_source.population!=='synthetic_fixture'||!p.context.comparison||p.context.categories.length!==1
      ||r.counts_state!=='exact'||r.cohort_state!=='complete'||!(r.sample_count>0)||!(r.independent_provider_count>0)
      ||!p.freshness.oldest_price_verified_at||!p.method.policy_version)
    ||r.counts_state==='exact'&&([r.candidate_count,r.sample_count,r.excluded_count,r.independent_provider_count].some(v=>v===null)
      ||r.candidate_count!==r.sample_count+r.excluded_count||r.independent_provider_count>r.sample_count)
    ||r.counts_state!=='exact'&&[r.candidate_count,r.sample_count,r.excluded_count,r.independent_provider_count,r.geographic_exclusions].some(v=>v!==null)
    ||r.cohort_state==='truncated'&&(p.statistics!==null||!p.reasons.includes('COHORT_TRUNCATED'))
    ||p.freshness.source_read_at!==null&&p.freshness.source_read_at>p.computed_at){
    ctx.addIssue({code:'custom',message:'Invalid pricing public projection.'});
  }
});}
const publicPricingInsightSchema=insightSchema();
function responseSchema(pricing){return obj({status:z.literal('pricing_analysis'),clarification:z.null(),
  message:z.string().min(1).max(2000),next_action:z.enum(['review_price_reference','manual_search']),
  task_revision:z.number().int().nonnegative(),pricing,
  metadata:obj({schema_version:z.literal('ai-v3-pricing-response-v1a'),prompt_version:z.literal('ai-v3-pricing-prompt-v1a'),
    location_authority:obj({status:z.literal('active'),revision:z.number().int().nonnegative()}),validated_at:instantSchema}),
}).superRefine((v,ctx)=>{
  if(v.message!==message(v.pricing)||v.next_action!==(v.pricing.outcome==='ok'?'review_price_reference':'manual_search')
    ||v.metadata.validated_at<v.pricing.computed_at||v.metadata.validated_at>=v.pricing.expires_at){
    ctx.addIssue({code:'custom',message:'Invalid deterministic pricing response.'});
  }
});}
const pricingPublicResponseSchema=responseSchema(publicPricingInsightSchema);
const pricingPublicV3ResponseSchema=responseSchema(insightSchema(true));
function createPricingResponseMapper({clock,sourceAdapter}){
  if(typeof clock!=='function')throw new TypeError('Trusted clock required.');
  return Object.freeze({render(ticket,scope,client){
    try{
      const verified=readVerifiedPricing(ticket,scope,client,clock()),r=verified.result;
      const pricing={schema_version:'pricing-insight-public-v1a',outcome:r.status,context:r.context,data_source:r.data_source,
        accounting:r.accounting,freshness:r.freshness,statistics:r.statistics?{median_minor:r.statistics.median.rounded_minor,
          lower_minor:r.statistics.reference_interval.lower.rounded_minor,upper_minor:r.statistics.reference_interval.upper.rounded_minor,
          interval_label:'empirical middle-half provider interval'}:null,
        reasons:r.reasons,limitations:r.limitations.map(code=>({code,message:LIMITATION_TEXT[code]})),
        method:{algorithm_version:r.algorithm_version,median_method:r.median_method,quantile_method:r.quantile_method,
          rounding_method:r.rounding_method,policy_version:r.policy_version},computed_at:r.computed_at,expires_at:r.expires_at};
      if(r.data_source.population!=='synthetic_fixture'&&r.status==='ok'&&verified.evidence_version!=='pricing-aggregate-evidence-v3')throw new PricingEvidenceError();
      return freeze(boundedParse(sourceAdapter?pricingPublicV3ResponseSchema:pricingPublicResponseSchema,{status:'pricing_analysis',clarification:null,message:message(pricing),
        next_action:r.status==='ok'?'review_price_reference':'manual_search',task_revision:verified.owner_scope.task_revision,pricing,
        metadata:{schema_version:'ai-v3-pricing-response-v1a',prompt_version:'ai-v3-pricing-prompt-v1a',
          location_authority:{status:'active',revision:verified.location_authority_revision},validated_at:verified.validated_at}},16000));
    }catch(error){if(error instanceof PricingEvidenceError)throw error;throw new PricingEvidenceError('PRICING_RENDER_INVALID');}
  }});
}
module.exports={createPricingResponseMapper,pricingPublicResponseSchema,publicPricingInsightSchema,pricingPublicV3ResponseSchema};
