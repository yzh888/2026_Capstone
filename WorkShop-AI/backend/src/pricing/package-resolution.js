'use strict';
// Bounded catalogue matching, not model reasoning. Customer words constrain a
// registered declaration; they never create identifiers, terms or price data.
const {digest}=require('./primitives');
const {same}=require('./trusted-configuration');
const normalize=s=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[-–—]/gu,' ').replace(/\s+/gu,' ').trim();
const word=s=>({plumber:'plumb',plumbing:'plumb',electrician:'electric',electrical:'electric',cleaner:'clean',cleaning:'clean',painter:'paint',painting:'paint'}[s]??s);
const tokens=s=>normalize(s).match(/[\p{L}\p{N}]+/gu)?.map(word)??[];
const generic=new Set(['a','an','the','job','jobs','service','services','package','packages']);
const numbers={one:'1',two:'2',three:'3',four:'4',five:'5',six:'6',seven:'7',eight:'8',nine:'9',ten:'10'};
const decimal=s=>{s=numbers[s]??s;const [a,b='']=s.split('.');return (a.replace(/^0+(?=\d)/u,'')||'0')+(b.replace(/0+$/u,'')?'.'+b.replace(/0+$/u,''):'');};
function inclusions(text){
 const result={};let rest=text.replace(/^[,\s]+/u,'');
 while(rest){
  rest=rest.replace(/^(?:with |but |and |the )/u,'');
  const match=rest.match(/^((?:labou?r|materials|tax|travel)(?:(?:,\s*| and )(?:labou?r|materials|tax|travel))*) (?:is |are )?(included|excluded|not applicable)(?:,\s*(.*))?$/u);
  if(!match)return null;
  for(const name of match[1].split(/,\s*| and /u)){
   const key=name==='labour'?'labor':name,value=match[2].replace(' ','_');
   if(result[key]&&result[key]!==value)return null;result[key]=value;
  }
  rest=match[3]??'';
 }
 return result;
}
function parsePackageText(body){
 const text=normalize(body).replace(/[.!?]+$/u,'');
 const match=text.match(/^(?:i mean|i need|i want|(?:please )?compare) (.+?),? (fixed price|hourly(?: rate)?|unit rate|starting price) for (one|two|three|four|five|six|seven|eight|nine|ten|\d+(?:\.\d+)?) (jobs?|hours?|items?|square metres?|square meters?)(.*)$/u);
 if(match){
  const costs=inclusions(match[5]);if(!costs)return {kind:'invalid'};
  const unit=match[4].replace(/s$/u,'').replace('meter','metre').replace(' ','_');
  if(match[2].startsWith('hourly')&&unit!=='hour')return {kind:'invalid'};
  return {kind:'description',description:match[1].replace(/,$/u,''),price_kind:match[2]==='fixed price'?'fixed':match[2]==='starting price'?'starting':'rate',
   quantity:decimal(match[3]),unit,inclusions:costs};
 }
 if(/^the (?:labou?r|materials|tax|travel) (?:is|are) /u.test(text)){
  const costs=inclusions(text);return costs?{kind:'constraints',inclusions:costs}:{kind:'invalid'};
 }
 // Only clearly referential price follow-ups may reuse a past resolution.
 if(/^(?:what about the price history for (?:that|the same) job|(?:please )?explain the (?:reference price|price history)|(?:please )?continue|thanks|thank you)$/u.test(text))return {kind:'followup'};
 return {kind:'invalid'};
}
function compatible(details,claim){
 return (!claim.price_kind||claim.price_kind===details.basis.price_kind)
  &&(!claim.unit||claim.unit===details.basis.unit)
  &&(!claim.quantity||claim.quantity===decimal(details.basis.quantity))
  &&Object.entries(claim.inclusions??{}).every(([name,value])=>details.scope.inclusions[name]===value);
}
function resolvePackageText(body,config,categories){
 const claim=parsePackageText(body);
 if(claim.kind!=='description')return {claim,package:null};
 if(categories.length!==1)return {claim,package:null};
 const category=categories[0],categoryWords=new Set(tokens(category.name??category.label));
 const description=tokens(claim.description),matches=config.packages.filter(p=>{
  if(p.category_id!==category.id||!compatible(p.details,claim))return false;
  const label=tokens(p.details.scope.label),specific=label.filter(t=>!generic.has(t)&&!categoryWords.has(t));
  const allowed=new Set([...label,...categoryWords,...generic]);
  return specific.length>0&&specific.every(t=>description.includes(t))&&description.every(t=>allowed.has(t));
 });
 return {claim,package:matches.length===1?matches[0]:null};
}
const stateKey=s=>digest({categories:s.category_ids,location:s.location_ref,authority:s.metadata.location_authority});
function savedPackageMatches(saved,p,config){
 const c=saved?.comparison;
 return saved?.catalogue_version===config.catalogue_version&&c
  &&same({currency:c.currency,basis:c.basis,scope:c.scope},{currency:p.details.currency,basis:p.details.basis,scope:p.details.scope});
}
async function resolveOwnedSelection(turn,scope,client,config,categories){
 const state=turn.task_snapshot;
 if(state.metadata.location_authority.status!=='active'||state.category_ids.length!==1
  ||turn.structured_content?.context?.category_id&&!state.category_ids.includes(turn.structured_content.context.category_id))return {};
 if(turn.structured_content?.pricing_selection){
  const checked=resolvePackageText(turn.body,config,categories),claim=checked.claim;
  if(claim.kind==='invalid'&&/\b(?:fixed price|hourly|unit rate|starting price|included|excluded)\b/iu.test(normalize(turn.body)))return {};
  const selection=turn.structured_content.pricing_selection;
  if(claim.kind==='description'&&(!checked.package||selection.package_id&&selection.package_id!==checked.package.id))return {};
  return {selection,claims:[claim],...(checked.package?{expected_details:checked.package.details}:{})};
 }
 const current=resolvePackageText(turn.body,config,categories);
 const selected=(p,row)=>({selection:{package_id:p.id},text_binding:{message_id:row.id,text_digest:digest(row.body),package_digest:digest(p),catalogue_version:config.catalogue_version}});
 if(current.claim.kind==='description')return current.package?selected(current.package,turn):{};
 if(!['constraints','followup'].includes(current.claim.kind))return {};
 // Read only owned, earlier user input and its saved PUBLIC Pricing context.
 // Never materialize private tool Capture, assistant prose or model reasoning.
 const rows=(await client.query(`SELECT m.id,m.body,m.structured_content,m.task_snapshot,m.processing_status,
  CASE WHEN a.structured_content->>'status'='pricing_analysis' THEN jsonb_build_object(
   'catalogue_version',a.structured_content->'source'->'catalogue_version',
   'comparison',a.structured_content->'pricing'->'context'->'comparison') END AS saved_package
  FROM ai_messages m JOIN ai_conversations c ON c.id=m.conversation_id
  LEFT JOIN ai_messages a ON a.conversation_id=m.conversation_id AND a.turn_id=m.id AND a.role='assistant'
  WHERE m.conversation_id=$1 AND c.user_id=$2 AND m.role='user' AND m.sequence_no<$3
  ORDER BY m.sequence_no DESC LIMIT 100`,[scope.conversation_id,scope.user_id,turn.sequence_no])).rows;
 const constraints=[current.claim];
 for(const row of rows){
  if(row.processing_status!=='completed'||!row.task_snapshot||stateKey(row.task_snapshot)!==stateKey(state))return {};
  const prior=resolvePackageText(row.body,config,categories),structured=row.structured_content?.pricing_selection;
  if(structured){
   if(!structured.package_id)return {selection:structured,claims:constraints}; // Owned quote/service checks still apply.
   const p=config.packages.find(p=>p.id===structured.package_id&&p.category_id===state.category_ids[0]);
   return p&&savedPackageMatches(row.saved_package,p,config)&&constraints.every(c=>compatible(p.details,c))?{selection:structured}:{};
  }
  if(prior.claim.kind==='description'){
   const p=prior.package;
   return p&&savedPackageMatches(row.saved_package,p,config)&&constraints.every(c=>compatible(p.details,c))?selected(p,row):{};
  }
  if(prior.claim.kind==='constraints'){constraints.push(prior.claim);continue;}
  if(prior.claim.kind!=='followup')return {};
 }
 return {};
}
function packageQuestion(packages){
 if(!packages.length)return 'No registered package is available for this category. Ask the provider to register and confirm the work, pricing basis, quantity and included costs.';
 const p=packages[0],d=p.details,b=d.basis;
 const basis=b.price_kind==='rate'?(b.unit==='hour'?'hourly rate':'unit rate'):`${b.price_kind} price`;
 const example=packages.length===1?` Registered: ${d.scope.label}; ${basis} for ${b.quantity} ${b.unit.replace('_',' ')}; `
  +Object.entries(d.scope.inclusions).map(([k,v])=>`${k} ${v.replace('_',' ')}`).join(', ')+'.'
  :' Available packages: '+packages.slice(0,3).map(p=>p.details.scope.label).join('; ')+'. Specify which scope and terms you mean.';
 return ('Describe the registered job package, pricing basis and quantity in your reply. If terms differ, specify the included and excluded costs.'+example).slice(0,400);
}
module.exports={parsePackageText,resolvePackageText,resolveOwnedSelection,packageQuestion,compatible};
