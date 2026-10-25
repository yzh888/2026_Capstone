'use strict';
const {createPricingService,normalizeListingRow}=require('../../pricing/pricing.service');
const {validateAcquisition}=require('../../pricing/source-contract');
const {instantSchema,unavailableResultSchema}=require('../../pricing/schemas');
const {sourceCaptureSchema,MAX_RESULT_BYTES}=require('../schemas/pricing-storage.schema');
const {boundedParse,PricingEvidenceError}=require('../schemas/pricing-evidence.schema');
const {verifyCapturedSource}=require('./pricing-evidence.service');
// Observe the ORIGINAL B calls, not a later source query. Invocation-local
// buffers cannot mix concurrent acquisitions and are not a persistence cache.
function createPricingCapturedService({mode='production',...dependencies}={}){
  return Object.freeze({async analyze(binding,client,runtime){
    if(mode!=='offline_mock')throw new PricingEvidenceError('PRICING_EVIDENCE_DISABLED');
    let context,policy,acquisition=null;const metadata=new Map();
    const {contextProvider,policyRegistry,repository,syntheticMetadataProvider,clock}=dependencies;
    try{
      const service=createPricingService({...dependencies,
        contextProvider:{resolve:async(...args)=>{
          const value=await contextProvider.resolve(...args);context=structuredClone(value);return value;
        }},policyRegistry:{lookup:async(...args)=>{
          const value=await policyRegistry.lookup(...args);policy=structuredClone(value);return value;
        }},repository:{sourceKind:repository.sourceKind,readCohort:async(...args)=>{
          const raw=await repository.readCohort(...args);
          const rows=validateAcquisition(structuredClone(raw),context,repository.sourceKind);
          acquisition={acquisition_version:'pricing-source-read-v1',source_kind:repository.sourceKind,rows};return raw;
        }},...(syntheticMetadataProvider?{syntheticMetadataProvider:{resolve:async(request,...args)=>{
          const value=await syntheticMetadataProvider.resolve(request,...args);metadata.set(request.row.service_id,structuredClone(value));return value;
        }}}:{}),
      });
      const outcome=await service.analyze(binding,client,runtime);
      if(outcome.kind==='unavailable')return {capture_outcome_version:'pricing-capture-outcome-v1',...outcome};
      const r=outcome.private_manifest;
      const batch={batch_version:'pricing-cohort-v1a',state:r.kind==='assessment_only'?'not_requested':r.has_more?'truncated':'complete',
        acquired_at:r.source_acquired_at,population:context.source_population,query_identity:r.query_identity,
        candidates:acquisition?acquisition.rows.slice(0,256).map(row=>normalizeListingRow(row,context,policy,r.source_acquired_at,metadata.get(row.service_id)??null)):[],
        has_more:r.has_more,known_geography_exclusions:null,snapshot_digest:r.source_snapshot_digest};
      const capture=boundedParse(sourceCaptureSchema,{capture_version:'pricing-source-capture-v1',analysis_input:{
        schema_version:'pricing-analysis-input-v1a',context,policy,batch,as_of:outcome.result.computed_at},outcome,acquisition},MAX_RESULT_BYTES);
      verifyCapturedSource(capture,{context,policy});
      return {capture_outcome_version:'pricing-capture-outcome-v1',kind:'captured_analysis',capture};
    }catch(error){
      const code=error?.code==='PRICING_RESOURCE_LIMIT'?'PRICING_RESOURCE_LIMIT':error?.code==='PRICING_TIMEOUT'?'PRICING_TIMEOUT':'PRICING_SOURCE_INVALID';
      return {capture_outcome_version:'pricing-capture-outcome-v1',kind:'unavailable',result:unavailableResultSchema.parse({
        schema_version:'pricing-service-unavailable-v1a',status:'unavailable',code,retryable_in_turn:false,
        computed_at:instantSchema.parse(clock()),statistics:null,accounting:null,evidence_ref:null})};
    }
  }});
}
module.exports={createPricingCapturedService};
