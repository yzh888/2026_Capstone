'use strict';

const {z}=require('zod');
const {modelObservationSchema,PricingEvidenceError,boundedParse}=require('../schemas/pricing-evidence.schema');
const {boundedCall}=require('../../pricing/source-contract');
const idsSchema=z.array(z.string().uuid()).max(20).refine(v=>new Set(v).size===v.length);
// Entirely separate from legacy facts/candidates/searchScopes/need citations.
// Loaders provide only owned Pricing event IDs; no whole event store scan.
async function loadPricingEvidenceLedger({mode='production',scope,client,eventRepository,evidenceService,clock}){
  if(mode!=='offline_mock')throw new PricingEvidenceError('PRICING_EVIDENCE_DISABLED');
  const deadline_at=new Date(Date.parse(clock())+5000).toISOString();
  const raw=await boundedCall(()=>eventRepository.listPricingIds(scope,client,21),{clock,deadline_at}).catch(error=>{
    throw new PricingEvidenceError(error?.code==='PRICING_TIMEOUT'?'PRICING_TIMEOUT':'PRICING_LEDGER_UNAVAILABLE');
  });
  if(Array.isArray(raw)&&raw.length>20)throw new PricingEvidenceError('PRICING_RESOURCE_LIMIT');
  const ids=idsSchema.parse(raw);
  const current=new Map(),history=[];
  for(const eventId of ids){
    const value=await evidenceService.verifyEvent(eventId,scope,client);
    if(value.kind==='historical'){history.push(value.summary);continue;}
    if(value.kind!=='current')continue;
    const e=value.envelope,id=e.data.insight_ref;
    if(current.has(id))throw new PricingEvidenceError('PRICING_DUPLICATE_INSIGHT');
    current.set(id,{eventId,expires_at:e.expires_at});
  }
  return Object.freeze({
    async selectors(){
      const ids=[];
      for(const [id,entry] of current){
        if(entry.expires_at<=clock())continue;
        const value=await evidenceService.verifyEvent(entry.eventId,scope,client);
        if(value.kind==='current'&&value.envelope.data.insight_ref===id)ids.push(id);
      }
      return ids;
    },
    historical(){return structuredClone(history);},
    async resolve(selector,trustedScope=scope,suppliedClient=client){
      const entry=current.get(selector);
      if(!entry)throw new PricingEvidenceError('PRICING_SELECTOR_INVALID');
      const value=await evidenceService.verifyEvent(entry.eventId,trustedScope,suppliedClient);
      if(value.kind!=='current'||value.envelope.data.insight_ref!==selector)throw new PricingEvidenceError('PRICING_SELECTOR_INVALID');
      const e=value.envelope;
      return boundedParse(modelObservationSchema,{tool_name:e.tool_name,tool_version:e.tool_version,status:'ok',
        task_revision:e.task_revision,insight_ref:selector,result:e.data.result,
        action:'select_observed_insight_or_continue_task',repeat_acquisition_allowed:false},8000);
    },
  });
}
module.exports={loadPricingEvidenceLedger};
