'use strict';
const {pricingPublicResponseSchema}=require('./pricing-response-mapper');
const {comparisonSchema,compareOwnedQuotation}=require('../../pricing/quotation-comparison');
const {canonicalStringify,roundHalfEven}=require('../../pricing/primitives');
const {z}=require('zod');
const productResponseSchema=z.object({...pricingPublicResponseSchema.shape,product_version:z.literal('pricing-product-v1'),quotation:comparisonSchema}).strict()
  .superRefine((v,ctx)=>{const {quotation,product_version,...base}=v;if(!pricingPublicResponseSchema.safeParse(base).success)
    ctx.addIssue({code:'custom',message:'Invalid underlying listing assessment.'});
    if(quotation.status==='compared'){
      const exact=quotation.reference_median_exact;
      if(v.pricing.outcome!=='ok'||!v.pricing.statistics||!v.pricing.context.comparison
        ||canonicalStringify(quotation.currency)!==canonicalStringify(v.pricing.context.comparison.currency)
        ||roundHalfEven({n:BigInt(exact.numerator),d:BigInt(exact.denominator)}).toString()!==v.pricing.statistics.median_minor)
        ctx.addIssue({code:'custom',message:'Quotation must use the grounded reference.'});
    }
  });
const supportedPricingResponseSchema=z.union([pricingPublicResponseSchema,productResponseSchema,require('./pricing-extended-response').extendedResponseSchema]);
function createQuotationFinalizer({loadSelection,loadContext,clock}){
  const proofs=new WeakMap();
  async function current(scope,client,result){
    const selection=await loadSelection(scope,client),context=await loadContext(scope,client);
    return compareOwnedQuotation({quoteId:selection?.quote_id,userId:scope.user_id,context,result,client,now:clock()});
  }
  return {async prepare(base,scope,client,result){
    const quotation=await current(scope,client,result);
    const dto=productResponseSchema.parse({...base,product_version:'pricing-product-v1',quotation});proofs.set(dto,{client,quotation,result});return dto;
  },async validate(dto,scope,client){
    const p=proofs.get(dto);if(!p||p.client!==client)throw Error('Quotation finalization client mismatch.');
    const latest=await current(scope,client,p.result);
    if(canonicalStringify(latest)!==canonicalStringify(p.quotation))throw Error('Quotation changed before save.');
  }};
}
module.exports={productResponseSchema,supportedPricingResponseSchema,createQuotationFinalizer};
