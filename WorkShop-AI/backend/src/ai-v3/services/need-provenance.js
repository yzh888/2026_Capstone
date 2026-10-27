// Existing field/message/quote references suffice: exact wording associates a
// reference with each need. This module grants no ownership or hard authority;
// callers load only owned, eligible user rows through the originating turn.
const same=(a,b)=>a.id===b.id&&a.description===b.description&&a.importance===b.importance;
const key=ref=>JSON.stringify([ref.message_id,ref.quote]);
const position=message=>BigInt(message.sequence_no);
const newest=items=>items.reduce((best,item)=>!best||position(item.message)>position(best.message)?item:best,null);
function support(ref,messages,description){
  const message=messages.find(row=>row.id===ref.message_id);
  return message&&message.body.includes(ref.quote)&&ref.quote.includes(description)?{ref,message}:null;
}
function policy(needs,state,messages){
  const prior=new Map();
  for(const need of state.needs){
    const sources=state.source_refs.filter(r=>r.field==='needs').map(r=>support(r,messages,need.description)).filter(Boolean);
    const latest=newest(sources);
    if(!latest||!['inferred','user_confirmed'].includes(state.metadata.field_status.needs))return null;
    prior.set(need.id,{need,sources,latest});
  }
  // An omission is not authorization to remove a custom need or evade recency
  // by renaming it. Empty/null proposals still preserve known state upstream.
  if(state.needs.some(need=>!needs.some(n=>n.id===need.id)))return null;
  const latest=newest([...prior.values()].map(p=>p.latest));
  return {prior,newFloor:latest?position(latest.message):0n};
}
function validateNeedReferences(needs,state,entries,messages){
  const p=policy(needs,state,messages);if(!p)return {valid:false,refs:[]};
  const refs=[];
  for(const need of needs){
    const previous=p.prior.get(need.id),unchanged=previous&&same(need,previous.need);
    // Literal preference inference cannot rewrite or demote an already
    // authorized hard constraint. Preserve its exact authoritative value.
    if(previous?.need.importance==='hard'&&!unchanged)return {valid:false,refs:[]};
    const candidates=entries.filter(e=>e.message.body.includes(e.ref.quote)&&e.ref.quote.includes(need.description));
    const selected=newest(candidates.filter(e=>unchanged
      ? position(e.message)>=position(previous.latest.message)&&previous.sources.some(old=>key(old.ref)===key(e.ref))
      : need.importance==='preference'&&position(e.message)>=(previous?position(previous.latest.message):p.newFloor)));
    if(!selected)return {valid:false,refs:[]};
    refs.push(selected.ref);
  }
  return {valid:true,refs:[...new Map(refs.map(ref=>[key(ref),ref])).values()]};
}
function bindNeedReferences(needs,state,messages){
  const p=policy(needs,state,messages);if(!p)return [];
  const entries=[];
  for(const need of needs){
    const previous=p.prior.get(need.id);
    if(previous&&same(need,previous.need)){entries.push(...previous.sources);continue;}
    for(const message of messages){
      const quotes=[...new Set([message.body,...message.body.split(/[.!?\n;]+/u).map(s=>s.trim())])];
      const quote=quotes.find(q=>q&&q.length<=2000&&message.body.includes(q)&&q.includes(need.description));
      if(quote)entries.push({message,ref:{field:'needs',message_id:message.id,quote}});
    }
  }
  return validateNeedReferences(needs,state,entries,messages).refs;
}
module.exports={bindNeedReferences,validateNeedReferences};
