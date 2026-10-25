'use strict';
const {createPricingAdmission}=require('./pricing-admission.service');
const {boundedCall}=require('../../pricing/source-contract');
const {PricingEvidenceError}=require('../schemas/pricing-evidence.schema');
const {instantSchema}=require('../../pricing/schemas');
// transaction is an explicitly injected Backend owner: it supplies the client,
// commits before resolving, rolls back on error, and enforces driver timeouts.
// No pool/BEGIN/COMMIT implementation is provided or activated here.
function createPricingDurableAdmission({mode='production',transaction,repository,clock}={}){
  if(mode==='offline_mock'&&[transaction,repository?.bind,clock].some(f=>typeof f!=='function'))throw new TypeError('Explicit Backend transaction owner required.');
  return Object.freeze({async admit(scope,callId,runtime){
    if(mode!=='offline_mock')throw new PricingEvidenceError('PRICING_EVIDENCE_DISABLED');
    try{
      instantSchema.parse(runtime.deadline_at);
      let checkDeadline;
      const result=await boundedCall(()=>transaction(async client=>{
        const bound=repository.bind(scope,runtime),{admissionStore}=bound;checkDeadline=bound.checkDeadline;
        const admitted=await createPricingAdmission({mode,clock,store:admissionStore}).admit(scope,callId,client);
        if(runtime.signal?.aborted||instantSchema.parse(clock())>=runtime.deadline_at)throw new PricingEvidenceError('PRICING_TIMEOUT');
        checkDeadline();return admitted;
      }),{...runtime,clock});
      checkDeadline();return result;
    }catch(error){if(error instanceof PricingEvidenceError)throw error;
      throw new PricingEvidenceError(error?.code==='PRICING_TIMEOUT'?'PRICING_TIMEOUT':'PRICING_ADMISSION_UNAVAILABLE');}
  }});
}
module.exports={createPricingDurableAdmission};
