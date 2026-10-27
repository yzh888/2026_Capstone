'use strict';
const {z}=require('zod');
const {pricingPublicV3ResponseSchema}=require('./pricing-response-mapper');
const {compareOwnedQuotation}=require('../../pricing/quotation-comparison');
const {quotationDetails,quoteDetailsSchema}=require('../../pricing/quotation-details');
const {analyticsSchema,analyzeObserved}=require('../../pricing/observed-analytics');
const {configurationFor,same}=require('../../pricing/trusted-configuration');
const {minorSchema,currencySchema,instantSchema}=require('../../pricing/schemas');
const {packageQuestion}=require('../../pricing/package-resolution');
const obj=s=>z.object(s).strict();
const scopeChoiceSchema=obj({status:z.enum(['confirmed','required']),question:z.string().min(1).max(400).nullable(),
 options:z.array(obj({id:z.string().min(1).max(80),label:z.string().min(1).max(160)})).max(256)});
const providerPriceSchema=z.discriminatedUnion('status',[
 obj({status:z.literal('not_requested')}),obj({status:z.literal('unavailable')}),
 obj({status:z.literal('available'),service_id:z.string().uuid(),provider_id:z.string().uuid(),amount_minor:minorSchema,
  currency:currencySchema,source_class:z.enum(['provider_declared','independently_verified']),confirmed_at:instantSchema,
  claim:z.literal('current_provider_listing_not_paid_job_price')}),
]);
const extendedResponseSchema=obj({...pricingPublicV3ResponseSchema.shape,product_version:z.literal('pricing-product-v2'),
 quotation:quoteDetailsSchema,analytics:analyticsSchema,
 provider_price:providerPriceSchema.optional(), // Existing saved v2 responses remain readable.
 source:obj({evidence_version:z.literal('pricing-aggregate-evidence-v3'),catalogue_version:z.string().min(1).max(80),
  admitted_classes:z.array(z.enum(['provider_declared','independently_verified'])).min(1).max(2)}),
 scope_choice:scopeChoiceSchema,
}).superRefine((v,c)=>{
 const {product_version,quotation,analytics,source,scope_choice,provider_price,...base}=v;
 if(!pricingPublicV3ResponseSchema.safeParse(base).success||analytics.population!==v.pricing.data_source.population
  ||scope_choice.status==='required'&&(scope_choice.question===null||v.pricing.outcome==='ok')
  ||scope_choice.status==='confirmed'&&(scope_choice.question!==null||scope_choice.options.length)
  ||quotation.comparison.status==='compared'&&(v.pricing.outcome!=='ok'||!same(quotation.comparison.currency,v.pricing.context.comparison?.currency))
  ||provider_price?.status==='available'&&(!same(provider_price.currency,v.pricing.context.comparison?.currency)
   ||!source.admitted_classes.includes(provider_price.source_class)))
  c.addIssue({code:'custom',message:'Invalid extended Pricing response.'});
});
function createExtendedFinalizer({loadSelection,loadAuthority,registry,sourceAdapter,analyticsPolicyRegistry,observations,clock}){
 const proofs=new WeakMap();
 async function build(base,scope,client,result){
  const a=await loadAuthority(scope,client),context=a.context,config=configurationFor(await registry.resolve(scope,client),context,clock());
  const selection=await loadSelection(scope,client),comparison=await compareOwnedQuotation({quoteId:selection?.quote_id,
   userId:scope.user_id,context,result,client,now:clock(),policy:config.policy});
  const analysis=await analyzeObserved({context,configuration:config,analyticsPolicy:await analyticsPolicyRegistry?.resolve(scope,client)??null,
   repository:observations,client,now:clock()});
  let serviceId=selection?.service_id;
  if(selection?.quote_id)serviceId=(await require('../../pricing/declaration.repository').readSource('quote',selection.quote_id,scope.user_id,client,{lock:true})).service_id;
  let provider_price={status:serviceId?'unavailable':'not_requested'};
  if(serviceId&&context.comparison){
   // Use exactly the same complete local cohort, declaration admission and
   // deterministic engine as the reference. No separate weaker price reader.
   const captured=await sourceAdapter.analyze(context,scope,client,{lockSources:true,deadline_at:a.deadline_at});
   const input=captured.capture.analysis_input,idx=input.batch.candidates.findIndex(c=>c.kind==='normalized'&&c.observation.service_id===serviceId);
   const candidate=input.batch.candidates[idx],d=captured.capture.declarations[idx];
   if(candidate){
    const o=candidate.observation,p=config.policy;
    const single={...input,batch:{...input.batch,candidates:[candidate],has_more:false,state:'complete'}};
    // Sample floors may suppress the aggregate; source/comparability exclusions
    // still apply to the selected listing itself.
    const checked=require('../../pricing/analysis').analyzeComparablePrices(single);
    if(checked.accounting.sample_count===1&&o.provenance.price_verified_at<=clock()
     &&Date.parse(clock())-Date.parse(o.provenance.price_verified_at)<p.max_price_age_seconds*1000)
     provider_price={status:'available',service_id:serviceId,provider_id:o.provider_id,amount_minor:o.amount_minor,
      currency:o.currency,source_class:d.review_status==='verified'?'independently_verified':'provider_declared',
      confirmed_at:o.provenance.price_verified_at,claim:'current_provider_listing_not_paid_job_price'};
   }
  }
  const hasPackage=!!context.comparison;
  const scope_choice=hasPackage?{status:'confirmed',question:null,options:[]}:
   {status:'required',question:packageQuestion(config.packages.filter(p=>context.categories.some(c=>c.id===p.category_id))),
    options:config.packages.filter(p=>context.categories.some(c=>c.id===p.category_id)).map(p=>({id:p.id,label:p.details.scope.label}))};
  return {value:extendedResponseSchema.parse({...base,product_version:'pricing-product-v2',provider_price,quotation:quotationDetails(comparison,result),
   analytics:analysis.value,source:{evidence_version:'pricing-aggregate-evidence-v3',catalogue_version:config.catalogue_version,
    admitted_classes:config.allowed_provenance},scope_choice}),commitment:analysis.commitment};
 }
 return {responseVersion:'pricing-product-v2',async prepare(base,scope,client,result){
   const out=await build(base,scope,client,result);proofs.set(out.value,{client,result,base,commitment:out.commitment});return out.value;
  },async validate(dto,scope,client){
   const p=proofs.get(dto);if(!p||p.client!==client)throw Error('Extended finalization client mismatch.');
   const latest=await build(p.base,scope,client,p.result);
   if(!same(latest.value,dto)||latest.commitment!==p.commitment)throw Error('Pricing observations changed before save.');
  }};
}
module.exports={extendedResponseSchema,createExtendedFinalizer};
