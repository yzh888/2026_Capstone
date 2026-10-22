'use strict';
const {createPricingGroundingService}=require('./pricing-grounding.service');
const {createPricingResponseMapper}=require('./pricing-response-mapper');
const {PricingEvidenceError}=require('../schemas/pricing-evidence.schema');
// The caller already owns the transaction and conversation/turn locks. This
// returns a frozen DTO only. No assistant insertion, state commit or turn finish.
function createPricingFinalization(options={}){
  const grounding=createPricingGroundingService(options);
  const mapper=options.mode==='offline_mock'?createPricingResponseMapper(options):null;
  return Object.freeze({async prepare(decision,scope,client,runtime){
    if(!mapper)throw new PricingEvidenceError('PRICING_EVIDENCE_DISABLED');
    return mapper.render(await grounding.validate(decision,scope,client,runtime),scope,client);
  },async prepareWithResult(decision,scope,client,runtime){
    if(!mapper)throw new PricingEvidenceError('PRICING_EVIDENCE_DISABLED');
    const verified=await grounding.validate(decision,scope,client,runtime);
    return {dto:mapper.render(verified,scope,client),result:verified.result};
  }});
}
module.exports={createPricingFinalization};
