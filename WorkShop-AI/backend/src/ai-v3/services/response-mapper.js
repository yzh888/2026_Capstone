const {publicResponseSchema}=require('../schemas/public-response.schema');
const {PHASE4_DECISION_VERSION}=require('../schemas/recommendation-decision.schema');
const caveatMessages=Object.freeze({
  reference_price_only:'Listing prices are reference prices, not final job costs.',
  quote_required:'Request a provider quote for the actual work.',
  availability_not_reserved:'Observed schedule overlap is not a booking or reservation guarantee.',
  availability_unknown:'Availability has not been established for this task.',
  approximate_location:'The location is a coarse area centre, not an exact service address.',
  distance_to_area_centre:'Distance is to a service-area centre, not live travel distance.',
  capability_provider_reported:'Listing capabilities are provider-reported and require confirmation.',
  no_reviews:'No ratings yet; review text or sentiment was not inspected.',
  incomplete_candidate_set:'These options use a bounded eligible database subset, not all possible providers.',
  facts_changed:'Earlier facts changed; current facts require reconsideration.',
});
function factValue(f){
  return f.fact_value&&typeof f.fact_value==='object'&&'value' in f.fact_value?f.fact_value.value:f.fact_value;
}
// Display parameter for client-side rendering of the same sentence: the raw price string, otherwise the JSON text used below.
function factParam(f){
  const value=factValue(f);
  return {path:f.fact_path,value:f.fact_path==='/service/price_minor'?String(value):JSON.stringify(value).slice(0,500)};
}
function renderFact(f,service,provider){
  const value=factValue(f);
  const prefix={
    '/service/title':'The listing title is','/service/description':'The listing description mentions',
    '/service/skills':'The listing reports skills','/provider/profile_description':'The provider profile states',
    '/provider/experience_years':'Recorded experience in years is','/provider/verification_status':'Recorded verification status is',
    '/provider/rating_average':'Aggregate listing rating is','/provider/rating_count':'Recorded rating count is',
    '/service/currency':'The listing currency is','/coverage/distance_km':'Distance to the service-area centre in km is',
    '/coverage/radius_km':'The recorded service-area radius in km is','/coverage/coverage':'The area covers the requested location',
    '/availability/published_overlap_minutes':'Published schedule overlap in minutes is',
    '/availability/free_overlap_minutes':'Free published overlap in minutes is','/availability/status':'Observed schedule status is',
  }[f.fact_path];
  if(f.fact_path==='/service/price_minor')return 'The reference listing price in minor units is '+value+' '+service.currency+'; request a quote';
  if(f.fact_path==='/provider/rating_average'&&provider.rating_count===0)return 'No ratings yet; the recorded rating count is 0';
  return prefix+' '+JSON.stringify(value).slice(0,500);
}
function applicableCaveats(item,grounded){
  const codes=new Set(['reference_price_only','quote_required','distance_to_area_centre']);
  if(item.candidate.service_area.location_precision==='area_centre')codes.add('approximate_location');
  if(item.provider.rating_count===0)codes.add('no_reviews');
  if(!grounded.searchComplete)codes.add('incomplete_candidate_set');
  if(item.availability){codes.add('availability_not_reserved');if(item.availability.status==='unknown')codes.add('availability_unknown');}
  if(item.rationales.some(r=>r.facts.some(f=>['/service/title','/service/description','/service/skills','/provider/profile_description'].includes(f.fact_path))))codes.add('capability_provider_reported');
  return codes;
}
function mapResponse(decision,grounded,state,promptVersion){
  const authority = state.metadata.location_authority ? {location_authority:require('../schemas/location-authority.schema').publicLocationAuthority(state)} : {};
  if(!['recommendations','no_match'].includes(decision.status))return publicResponseSchema.parse({status:decision.status,clarification:decision.clarification,
    message:decision.status==='clarification'?'Please answer the task question to continue.':decision.status==='out_of_scope'?'I can help with local service requests in Türkiye.':'AI assistance is unavailable. You can use manual search.',
    next_action:decision.status==='clarification'?'answer_clarification':'manual_search',task_revision:state.metadata.revision,
    metadata:{prompt_version:promptVersion,schema_version:'ai-v3-phase3-decision-v1',...authority}});
  if(!grounded||grounded.taskRevision!==state.metadata.revision)throw Error('Grounded current result required.');
  const recommendations=grounded.selected.map((item,index)=>{
    const {provider,service,candidate,availability}=item,allowed=applicableCaveats(item,grounded);
    for(const code of item.selection.caveat_codes){if(!allowed.has(code))throw Error('Caveat is not applicable.');allowed.add(code);}
    const {area_id,location_id,...coverage}=candidate.service_area;
    return {provider_id:provider.provider_id,service_id:service.service_id,rank:index+1,business_name:provider.business_name,
      experience_years:provider.experience_years,verification_status:provider.verification_status,
      rating:{average:provider.rating_count===0?null:provider.rating_average,count:provider.rating_count,label:provider.rating_count===0?'No ratings yet':'Aggregate listing rating'},
      service:{title:service.title,description:service.description,category:{id:service.category_id,name:service.category_name,slug:service.category_slug},
        reference_price:{minor:service.price_minor,currency:service.currency,semantics:'reference'}},coverage,
      availability:availability?Object.fromEntries(['starts_at','ends_at','timezone','published_overlap_minutes','free_overlap_minutes','status','reservation_guaranteed'].map(k=>[k,availability[k]])):null,
      rationales:item.rationales.map(r=>({need_id:r.need.id,relation:r.relation,evidence_ids:r.facts.map(f=>f.id),
        facts:r.facts.map(factParam),need_description:r.need.description,
        text:r.facts.map(f=>renderFact(f,service,provider)).join('; ')+'. '+(r.relation==='possible_fit'?'This may fit your stated need: ':r.relation==='supports_need'?'This is recorded evidence relevant to your need: ':r.relation==='tradeoff'?'Consider this tradeoff for your need: ':'Evidence is insufficient to confirm this need: ')+r.need.description})),
      caveats:[...allowed].map(code=>({code,message:caveatMessages[code]})),evidence_ids:item.evidence_ids,
      observed_at:item.observed_at,expires_at:item.expires_at};
  });
  return publicResponseSchema.parse({status:decision.status,clarification:null,recommendations,
    message:decision.status==='recommendations'?'Grounded provider options for your task. Reference prices require a quote.':'No eligible match was found under the current confirmed constraints.',
    next_action:decision.status==='recommendations'?'contact_provider':'manual_search',task_revision:state.metadata.revision,
    coverage:{basis:'eligible_database_subset',search_complete:grounded.searchComplete},
    caveats:grounded.searchComplete?[]:[{code:'incomplete_candidate_set',message:caveatMessages.incomplete_candidate_set}],
    metadata:{prompt_version:promptVersion,schema_version:PHASE4_DECISION_VERSION,...authority}});
}
module.exports={mapResponse,caveatMessages,applicableCaveats,renderFact,factParam};
