import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../api/client';
import { messageForError } from '../../utils/errors';
export function PricingDeclarationEditor({kind,id}:{kind:'service'|'quote';id:string}) {
  const [source,setSource]=useState<{source_revision:string;amount_minor:string;currency:string;review_status:string}|null>(null);
  const [form,setForm]=useState({price_kind:'',unit:'',quantity:'',scope_key:'',scope_version:'',label:'',terms_key:'',terms_version:'',fraction_digits:'',registry_version:'',labor:'',materials:'',tax:'',travel:''});
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const path=`/pricing-declarations/${kind}/${id}`;
  const load=()=>apiRequest<{pricing:NonNullable<typeof source>}>(path).then(r=>setSource(r.pricing));
  useEffect(()=>{void load().catch(e=>setMessage(messageForError(e)));},[path]);
  async function submit(event:FormEvent){
    event.preventDefault();if(!source)return;setBusy(true);setMessage('');
    try {
      await apiRequest(path,{method:'PUT',body:JSON.stringify({expected_revision:source.source_revision,expected_amount_minor:source.amount_minor,
        details:{schema_version:'provider-price-declaration-v1',currency:{code:source.currency,fraction_digits:Number(form.fraction_digits),registry_version:form.registry_version},
          basis:{price_kind:form.price_kind,unit:form.unit,quantity:form.quantity},scope:{scope_key:form.scope_key,scope_version:form.scope_version,label:form.label,
            terms_key:form.terms_key,terms_version:form.terms_version,inclusions:{labor:form.labor,materials:form.materials,tax:form.tax,travel:form.travel}}}})});
      await load();setMessage('Declaration saved as provider-declared. Independent review is pending.');
    }catch(e){setMessage(messageForError(e));}finally{setBusy(false);}
  }
  return <section className="business-card"><h2>Confirm what this price covers</h2>
    <p>Legacy prices have unknown terms. Do not guess a package, unit or inclusion. A declaration is not proof of a paid job or an independently verified price.</p>
    {source&&<p>Current amount: {source.amount_minor} minor units ({source.currency}). Metadata status: {source.review_status}. Editing the source price or terms requires confirmation again.</p>}
    <form className="business-form" onSubmit={submit}>
      <label>Price type<select required value={form.price_kind} onChange={e=>setForm({...form,price_kind:e.target.value})}><option value="">Unknown / select explicitly</option>{['fixed','rate','starting'].map(v=><option key={v}>{v}</option>)}</select></label>
      <label>Unit<select required value={form.unit} onChange={e=>setForm({...form,unit:e.target.value})}><option value="">Unknown / select explicitly</option>{['job','hour','item','square_metre'].map(v=><option key={v}>{v}</option>)}</select></label>
      {(['quantity','scope_key','scope_version','label','terms_key','terms_version','fraction_digits','registry_version'] as const).map(key=><label key={key}>{key.replaceAll('_',' ')}<input required maxLength={key==='label'?160:80} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}
      {(['labor','materials','tax','travel'] as const).map(key=><label key={key}>{key}<select required value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}><option value="">Unknown / select explicitly</option>{['included','excluded','not_applicable'].map(v=><option key={v}>{v}</option>)}</select></label>)}
      <button disabled={busy||!source} type="submit">Confirm current price and terms</button>
    </form>{message&&<p role="status">{message}</p>}
  </section>;
}
