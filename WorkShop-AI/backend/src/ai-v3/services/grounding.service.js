const { recommendationDecisionSchema } = require('../schemas/recommendation-decision.schema');
const { validateToolResult } = require('../schemas/tool-results.schemas');
const { taskStateSchema } = require('../schemas/task-state.schema');
const { loadEvidenceLedger } = require('../orchestration/evidence-ledger');
const { createToolEventRepository } = require('../repositories/tool-event.repository');
const { createCatalogRepository } = require('../repositories/catalog.repository');
const { createProviderEvidenceRepository } = require('../repositories/provider-evidence.repository');
const { createAvailabilityRepository } = require('../repositories/availability.repository');
const { requireRetrievalState, requireTaskInterval } = require('./eligibility.service');
const { calculateAvailability } = require('./availability.service');
const { AppError } = require('../../utils/app-error');
const { applicableCaveats } = require('./response-mapper');
const { searchSemantics } = require('./search-semantics.service');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const pair=r=>r.provider_id+':'+r.service_id;
const textPaths=new Set(['/service/title','/service/description','/service/skills','/provider/profile_description']);
const measuredPaths=new Set(['/provider/experience_years','/provider/verification_status','/provider/rating_average','/provider/rating_count',
  '/service/price_minor','/service/currency','/coverage/distance_km','/coverage/radius_km','/coverage/coverage',
  '/availability/published_overlap_minutes','/availability/free_overlap_minutes','/availability/status']);
const issue=(code,path=[])=>({code,path});
function groundingFailure(issues){const error=new AppError(409,'RECOMMENDATION_GROUNDING_FAILED','Recommendation could not be grounded.');error.issues=issues.slice(0,20);return error;}

// Only trusted callers supply this owned, validated full ledger and current rows.
// This guard neither chooses candidates nor calculates a recommendation value.
function validateGrounding(input,{scope,state,ledger,currentRows=[],coverageRows=[],availabilityByPair=new Map(),location,now=Date.now()}){
  const decision=recommendationDecisionSchema.parse(input),issues=[],selected=[];
  if(!ledger.context||['user_id','conversation_id','turn_id','task_revision'].some(key=>ledger.context[key]!==scope[key])
    ||state.metadata.revision!==scope.task_revision)throw groundingFailure([issue('EVIDENCE_CONTEXT_INVALID')]);
  const results=ledger.results.map(validateToolResult).filter(r=>r.task_revision===scope.task_revision&&Date.parse(r.expires_at)>now&&Date.parse(r.observed_at)<=now+1000);
  const searches=results.filter(r=>r.tool_name==='search_providers'),searchComplete=searches.length>0&&searches.every(r=>!r.data.has_more&&!r.data.truncated);
  if(decision.status==='no_match'){
    if(ledger.candidates.size||searches.some(r=>r.data.candidates.length))throw groundingFailure([issue('NO_MATCH_NOT_SUPPORTED')]);
    const base=searches.filter(r=>ledger.searchScopes?.get(r.tool_event_id)==='base_confirmed_constraints');
    if(!base.some(r=>searchSemantics(r,'base_confirmed_constraints').no_match_authority))throw groundingFailure([issue('BASE_SEARCH_REQUIRED')]);
    return {decision,selected,searchComplete:true,candidateCount:ledger.candidates.size,taskRevision:scope.task_revision};
  }
  if(decision.status!=='recommendations')return {decision,selected,searchComplete,taskRevision:scope.task_revision};
  const confirmedSchedule=['starts_at','ends_at','timezone'].every(field=>state[field]!=null&&state.metadata.field_status[field]==='user_confirmed');
  const factResults=new Map(results.flatMap(r=>r.evidence.map(f=>[f.id,r])));
  for(const [index,selection] of decision.recommendations.entries()){
    const path=['recommendations',index],key=pair(selection),candidate=ledger.candidates.get(key);
    if(!candidate||candidate.provider_id!==selection.provider_id||candidate.service.provider_id!==selection.provider_id){issues.push(issue('CANDIDATE_REQUIRED',path));continue;}
    const observation=results.filter(r=>r.tool_name==='get_provider_details').map(r=>({result:r,provider:r.data.providers.find(p=>p.provider_id===selection.provider_id)}))
      .filter(v=>v.provider?.services.some(s=>s.service_id===selection.service_id));
    if(!observation.length){issues.push(issue('DETAIL_EVIDENCE_REQUIRED',path));continue;}
    const {result:detailResult,provider}=observation.at(-1),service=provider.services.find(s=>s.service_id===selection.service_id);
    const row=currentRows.find(r=>r.provider_id===selection.provider_id&&r.service_id===selection.service_id);
    if(!row){issues.push(issue('CURRENT_ELIGIBILITY_FAILED',path));continue;}
    const referenced=[...provider.evidence_ids,...service.evidence_ids,...candidate.evidence_ids,...candidate.service.evidence_ids];
    const facts=[...ledger.facts.values()].filter(f=>f.provider_id===selection.provider_id&&(f.service_id===null||f.service_id===selection.service_id));
    const conflicts=new Map();
    for(const f of facts){const k=f.fact_path+':'+f.source_record_id;if(conflicts.has(k)&&!same(conflicts.get(k),f.fact_value))issues.push(issue('FACTS_CHANGED',path));else conflicts.set(k,f.fact_value);}
    for(const id of referenced){
      const fact=ledger.facts.get(id),enclosing=factResults.get(id);
      if(!fact||!enclosing){issues.push(issue('FACT_EVIDENCE_REQUIRED',path));continue;}
      if(fact.source_table==='providers'&&fact.source_updated_at!==row.provider_updated_at.toISOString()
        ||fact.source_table==='services'&&fact.source_updated_at!==row.service_updated_at.toISOString()
        ||fact.source_table==='categories'&&fact.source_updated_at!==row.category_updated_at.toISOString())issues.push(issue('FACTS_CHANGED',path));
    }
    for(const field of ['business_name','profile_description','experience_years','verification_status','rating_count'])if(!same(provider[field],row[field]))issues.push(issue('FACTS_CHANGED',path));
    if(provider.rating_average!==Number(row.rating_average))issues.push(issue('FACTS_CHANGED',path));
    for(const field of ['title','description','skills','category_id','price_minor','currency'])if(!same(service[field],row[field]))issues.push(issue('FACTS_CHANGED',path));
    if(service.category_name!==row.category_name||service.category_slug!==row.category_slug)issues.push(issue('FACTS_CHANGED',path));
    if(state.verified_only&&(state.metadata.field_status.verified_only!=='user_confirmed'||provider.verification_status!=='verified'))issues.push(issue('VERIFICATION_REQUIRED',path));
    if(!state.category_ids.includes(service.category_id))issues.push(issue('TASK_CONTEXT_INVALID',path));
    if(state.budget_max_minor!==null&&state.metadata.field_status.budget_max_minor==='user_confirmed'){
      if(state.currency===null||state.metadata.field_status.currency!=='user_confirmed'||service.currency!==state.currency
        ||BigInt(service.price_minor)>BigInt(state.budget_max_minor))issues.push(issue('REFERENCE_PRICE_CONSTRAINT_FAILED',path));
    }
    const distance=ledger.facts.get(candidate.evidence_ids.find(id=>ledger.facts.get(id)?.fact_path==='/coverage/distance_km'));
    const area=coverageRows.find(a=>a.id===candidate.service_area.area_id&&a.provider_id===selection.provider_id);
    if(!distance||!factResults.has(distance.id)||!area||!location||distance.fact_value.location_ref!==state.location_ref
      ||distance.fact_value.requested_location.latitude!==location.latitude||distance.fact_value.requested_location.longitude!==location.longitude
      ||distance.fact_value.requested_location.source_updated_at!==location.source_updated_at
      ||distance.fact_value.area.radius_km!==Number(area.radius_km)||distance.fact_value.area.centre.location_id!==area.location_id
      ||distance.fact_value.area.centre.latitude!==Number(area.latitude)||distance.fact_value.area.centre.longitude!==Number(area.longitude)
      ||distance.fact_value.area.centre.source_updated_at!==area.updated_at.toISOString()||candidate.service_area.distance_km>candidate.service_area.radius_km
      ||candidate.service_area.coverage!==true)issues.push(issue('COVERAGE_INVALID',path));
    const availabilityResults=results.filter(r=>r.tool_name==='check_provider_availability'&&pair(r.data)===key);
    const availability=availabilityResults.at(-1)?.data||null;
    const usesAvailability=selection.rationales.some(r=>r.evidence_ids.some(id=>ledger.facts.get(id)?.fact_path.startsWith('/availability/')));
    const requiresAvailability=confirmedSchedule||state.require_schedule_overlap||usesAvailability;
    if(requiresAvailability&&!availability)issues.push(issue('AVAILABILITY_EVIDENCE_REQUIRED',path));
    if(availability){
      const actual=availabilityByPair.get(key);
      if(!actual||['starts_at','ends_at','timezone'].some(field=>state[field]===null||state.metadata.field_status[field]!=='user_confirmed'
        ||(field==='timezone'?availability[field]!==state[field]:Date.parse(availability[field])!==Date.parse(state[field]))))issues.push(issue('AVAILABILITY_CONTEXT_INVALID',path));
      if(actual&&['status','published_overlap_minutes','free_overlap_minutes','published_intervals','free_published_intervals','reservation_guaranteed']
        .some(field=>!same(availability[field],actual[field])))issues.push(issue('FACTS_CHANGED',path));
      if(state.require_schedule_overlap&&(state.metadata.field_status.require_schedule_overlap!=='user_confirmed'
        ||availability.status!=='published_overlap'||availability.free_overlap_minutes<=0))issues.push(issue('HARD_SCHEDULE_FAILED',path));
    }
    const rationales=[];
    for(const [ri,rationale] of selection.rationales.entries()){
      const rp=[...path,'rationales',ri],need=state.needs.find(n=>n.id===rationale.need_id);
      if(!need){issues.push(issue('NEED_REQUIRED',rp));continue;}
      const cited=rationale.evidence_ids.map(id=>ledger.facts.get(id));
      if(cited.some((f,fi)=>!f||!factResults.has(rationale.evidence_ids[fi])||f.provider_id!==selection.provider_id
        ||(f.service_id!==null&&f.service_id!==selection.service_id))){issues.push(issue('CITATION_CONTEXT_INVALID',rp));continue;}
      if(cited.some(f=>!textPaths.has(f.fact_path)&&!measuredPaths.has(f.fact_path)))issues.push(issue('UNSUPPORTED_RATIONALE_FACT',rp));
      if(rationale.relation==='supports_need'&&cited.some(f=>textPaths.has(f.fact_path)||f.epistemic_status==='unknown'
        ||f.fact_path==='/provider/rating_average'&&provider.rating_count===0
        ||f.fact_path==='/availability/status'&&f.fact_value!=='published_overlap'
        ||f.fact_path.endsWith('overlap_minutes')&&f.fact_value.value<=0))issues.push(issue('UNSUPPORTED_RATIONALE_RELATION',rp));
      if(rationale.relation!=='insufficient_evidence'&&cited.some(f=>['/service/price_minor','/service/currency'].includes(f.fact_path))
        &&state.currency!==service.currency)issues.push(issue('CURRENCY_COMPARISON_INVALID',rp));
      rationales.push({need,relation:rationale.relation,facts:cited});
    }
    const evidence_ids=[...new Set([...referenced,...selection.rationales.flatMap(r=>r.evidence_ids),...(availability?.evidence_ids||[])])];
    const sources=evidence_ids.map(id=>factResults.get(id)).filter(Boolean);
    const item={selection,provider,service,candidate,availability,rationales,
      observed_at:new Date(Math.min(...sources.map(r=>Date.parse(r.observed_at)))).toISOString(),
      expires_at:new Date(Math.min(...sources.map(r=>Date.parse(r.expires_at)))).toISOString(),evidence_ids};
    const allowed=applicableCaveats(item,{searchComplete});
    if(selection.caveat_codes.some(code=>!allowed.has(code)))issues.push(issue('CAVEAT_NOT_APPLICABLE',path));
    selected.push(item);
  }
  if(issues.length)throw groundingFailure(issues);
  return {decision,selected,searchComplete,candidateCount:ledger.candidates.size,taskRevision:scope.task_revision};
}

function createGroundingService({transaction,locationService}){
  const events=createToolEventRepository(),catalog=createCatalogRepository(),providers=createProviderEvidenceRepository(),availability=createAvailabilityRepository();
  async function readAndValidate(decision,scope,client){
    const turn=await events.scope(scope,client,true),state=taskStateSchema.parse(turn.task_snapshot);
    const ledger=await loadEvidenceLedger(scope,events,client);
    await requireRetrievalState(state,{}, {scope,state,turn,client,catalog});
    const selections=decision.recommendations||[],providerIds=selections.map(r=>r.provider_id),serviceIds=selections.map(r=>r.service_id);
    // Lock selected factual rows through final persistence; nothing is selected or substituted here.
    await client.query('SELECT p.id FROM providers p JOIN users u ON u.id=p.user_id JOIN services s ON s.provider_id=p.id JOIN categories c ON c.id=s.category_id WHERE p.id=ANY($1::uuid[]) AND s.id=ANY($2::uuid[]) FOR SHARE OF p,u,s,c',[providerIds,serviceIds]);
    await client.query('SELECT ur.user_id FROM user_roles ur JOIN providers p ON p.user_id=ur.user_id WHERE p.id=ANY($1::uuid[]) FOR SHARE OF ur',[providerIds]);
    const areaIds=selections.map(r=>ledger.candidates.get(pair(r))?.service_area.area_id).filter(Boolean);
    const coverageRows=(await client.query('SELECT a.id,a.provider_id,a.location_id,a.radius_km,l.latitude,l.longitude,l.updated_at FROM provider_service_areas a JOIN locations l ON l.id=a.location_id WHERE a.id=ANY($1::uuid[]) FOR SHARE OF a,l',[areaIds])).rows;
    if(state.metadata.location?.source_id)await client.query('SELECT id FROM locations WHERE id=$1 FOR SHARE',[state.metadata.location.source_id]);
    const location=await locationService.resolveReference(state.location_ref,scope,catalog,client);
    const currentRows=await providers.details(providerIds,serviceIds,state,location,client),availabilityByPair=new Map();
    for(const selection of selections){
      if(!ledger.results.some(r=>r.tool_name==='check_provider_availability'&&pair(r.data)===pair(selection)))continue;
      const args={provider_id:selection.provider_id,service_id:selection.service_id,starts_at:state.starts_at,ends_at:state.ends_at,timezone:state.timezone};
      requireTaskInterval(state,args);
      const schedules=await availability.schedules(selection.provider_id,client),busy=await availability.busy(selection.provider_id,args.starts_at,args.ends_at,client);
      const {busy_intervals,...data}=calculateAvailability(schedules,busy,args);availabilityByPair.set(pair(selection),data);
    }
    return validateGrounding(decision,{scope,state,ledger,currentRows,coverageRows,availabilityByPair,location});
  }
  return {validate:(decision,scope,client)=>client?readAndValidate(decision,scope,client):transaction(c=>readAndValidate(decision,scope,c))};
}
module.exports={createGroundingService,validateGrounding,groundingFailure,textPaths,measuredPaths};
