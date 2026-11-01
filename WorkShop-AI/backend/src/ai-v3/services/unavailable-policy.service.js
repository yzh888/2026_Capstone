'use strict';
const {z}=require('zod');
const reasons=['RETRIEVAL_FAILED','EVIDENCE_VALIDATION_FAILED','INVESTIGATION_LIMIT_REACHED','DECISION_FORMAT_FAILED'];
const reasonSchema=z.enum(reasons).nullable(),instances=new WeakSet();
const owner=z.object({user_id:z.string().uuid(),conversation_id:z.string().uuid(),turn_id:z.string().uuid(),task_revision:z.number().int().nonnegative()}).strict();
const evidenceSchema=z.object({scope:owner,retrieval_errors:z.array(z.object({tool_name:z.enum(['search_providers','get_provider_details']),code:z.string().regex(/^[A-Z][A-Z0-9_]{0,79}$/)}).strict()).max(20)}).strict();
const retrievalFailures=new Set(['TOOL_EXECUTION_FAILED','CANDIDATE_UNAVAILABLE','TOOL_RESULT_LIMIT','FACT_LIMIT_EXCEEDED']);
const factualIssues=new Set(['FACTS_CHANGED','CURRENT_ELIGIBILITY_FAILED','COVERAGE_INVALID','DETAIL_EVIDENCE_REQUIRED','FACT_EVIDENCE_REQUIRED','VERIFICATION_REQUIRED','REFERENCE_PRICE_CONSTRAINT_FAILED','AVAILABILITY_EVIDENCE_REQUIRED','HARD_NEED_UNPROVEN']);
const guidance='\nUNAVAILABLE POLICY V1: Every terminal decision includes unavailable_reason. It is null for every status except unavailable. For unavailable choose only a current, server-verifiable reason: RETRIEVAL_FAILED means a current search/details tool actually failed; EVIDENCE_VALIDATION_FAILED means the server actually rejected current recommendation evidence; INVESTIGATION_LIMIT_REACHED means the existing factual tool budget was reached; DECISION_FORMAT_FAILED means an actual structure repair was already used. Your claim is not evidence: Backend verifies the current owned turn/revision and its own failure records. Successful retrieval alone does not justify unavailable. If the server rejects the reason, reconsider the decision using its one shared terminal repair, with no further tools: a truthful material clarification, proven no_match or grounded recommendations remains your choice. Never invent a failure, force a recommendation, change provider ordering, or claim global absence. This policy does not change geographic scope.';
function isUnavailablePolicy(value){return instances.has(value);}
function createUnavailablePolicy({mode='disabled',loadEvidence}={}){
 if(mode==='disabled')return null;
 if(!['enforced','diagnostic_proposal'].includes(mode)||typeof loadEvidence!=='function'
  ||(mode==='diagnostic_proposal'&&process.env.NODE_ENV!=='test'))throw new TypeError('Trusted policy evidence composition required.');
 const policy=Object.freeze({
  version:'unavailable-policy-v1',
  instructionsFor:base=>base+guidance,
  outputSchema(base,pricing){
   const out=structuredClone(base),branches=pricing?out.properties.decision.anyOf:[out];
   for(const branch of branches){branch.properties.unavailable_reason={anyOf:[{type:'string',enum:[...reasons]},{type:'null'}]};branch.required=[...branch.required,'unavailable_reason'];}
   return out;
  },
  extract(raw,pricing){
   const node=pricing?raw?.decision:raw;
   const reason=reasonSchema.parse(node?.unavailable_reason),decision={...node};delete decision.unavailable_reason;
   return {terminal:pricing?{...raw,decision}:decision,reason};
  },
  async assess(reason,{scope,structureFailures=0,groundingIssues=[],repairsUsed=0,toolBudgetExhausted=false}){
   const fail=code=>({supported:false,code});
   if(!reasonSchema.safeParse(reason).success)return fail('UNAVAILABLE_REASON_INVALID');
   if(reason===null)return fail('UNAVAILABLE_REASON_REQUIRED');
   let facts;try{facts=evidenceSchema.parse(await loadEvidence(owner.parse(scope)));}catch{return fail('UNAVAILABLE_EVIDENCE_UNAVAILABLE');}
   if(Object.keys(owner.shape).some(key=>facts.scope[key]!==scope[key]))return fail('UNAVAILABLE_EVIDENCE_CONTEXT_INVALID');
   const supported=reason==='RETRIEVAL_FAILED'?facts.retrieval_errors.some(error=>retrievalFailures.has(error.code))
    :reason==='EVIDENCE_VALIDATION_FAILED'?groundingIssues.some(issue=>factualIssues.has(issue.code))
    :reason==='INVESTIGATION_LIMIT_REACHED'?toolBudgetExhausted===true
    :structureFailures>0&&repairsUsed>0;
   return supported?{supported:true,reason}:fail('UNAVAILABLE_REASON_NOT_VERIFIED');
  },
 });instances.add(policy);return policy;
}
// Standard startup supplies the same transaction owner as task/pricing work.
// No request, model output or environment JSON can supply an evidence loader.
function createOwnedUnavailablePolicy({transaction}){
 if(typeof transaction!=='function')throw new TypeError('Backend transaction owner required.');
 const repository=require('../repositories/tool-event.repository').createToolEventRepository();
 return createUnavailablePolicy({mode:'enforced',loadEvidence:scope=>transaction(async client=>{
  const turn=await repository.scope(scope,client,true);
  if(turn.task_snapshot?.metadata?.revision!==scope.task_revision)throw new Error('Policy revision mismatch.');
  const rows=await repository.listLegacyEvidence(scope,client);
  return {scope,retrieval_errors:rows.filter(row=>['search_providers','get_provider_details'].includes(row.tool_name)
   &&row.conversation_id===scope.conversation_id&&row.turn_id===scope.turn_id&&row.task_revision===scope.task_revision
   &&row.status==='failed'&&row.result?.status==='error')
   .map(row=>({tool_name:row.tool_name,code:row.result.error?.code??'UNRECOGNIZED_FAILURE'}))};
 })});
}
module.exports={createUnavailablePolicy,createOwnedUnavailablePolicy,isUnavailablePolicy,reasons};
