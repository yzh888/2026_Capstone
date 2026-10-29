import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../api/client';
import { userMessageText, type UserMessage } from '../../utils/errors';
import { useTranslation } from 'react-i18next';
export function PricingDeclarationEditor({kind,id}:{kind:'service'|'quote';id:string}) {
  const { t } = useTranslation();
  const label=(value:string)=>t(`assistant.pricing.values.${value}` as never,{defaultValue:value}) as string;
  const [source,setSource]=useState<{source_revision:string;amount_minor:string;currency:string;review_status:string}|null>(null);
  const [form,setForm]=useState({price_kind:'',unit:'',quantity:'',scope_key:'',scope_version:'',label:'',terms_key:'',terms_version:'',fraction_digits:'',registry_version:'',labor:'',materials:'',tax:'',travel:''});
  const [message,setMessage]=useState<UserMessage|null>(null),[busy,setBusy]=useState(false);
  const path=`/pricing-declarations/${kind}/${id}`;
  const load=()=>apiRequest<{pricing:NonNullable<typeof source>}>(path).then(r=>setSource(r.pricing));
  useEffect(()=>{void load().catch(e=>setMessage({error:e}));},[path]);
  async function submit(event:FormEvent){
    event.preventDefault();if(!source)return;setBusy(true);setMessage(null);
    try {
      await apiRequest(path,{method:'PUT',body:JSON.stringify({expected_revision:source.source_revision,expected_amount_minor:source.amount_minor,
        details:{schema_version:'provider-price-declaration-v1',currency:{code:source.currency,fraction_digits:Number(form.fraction_digits),registry_version:form.registry_version},
          basis:{price_kind:form.price_kind,unit:form.unit,quantity:form.quantity},scope:{scope_key:form.scope_key,scope_version:form.scope_version,label:form.label,
            terms_key:form.terms_key,terms_version:form.terms_version,inclusions:{labor:form.labor,materials:form.materials,tax:form.tax,travel:form.travel}}}})});
      await load();setMessage({key:'assistant.pricing.declaration.saved'});
    }catch(e){setMessage({error:e});}finally{setBusy(false);}
  }
  return <section className="business-card"><h2>{t('assistant.pricing.declaration.title')}</h2>
    <p>{t('assistant.pricing.declaration.notice')}</p>
    {source&&<p>{t('assistant.pricing.declaration.current',{amount:source.amount_minor,currency:source.currency,status:label(source.review_status)})}</p>}
    <form className="business-form" onSubmit={submit}>
      <label>{t('assistant.pricing.declaration.priceType')}<select required value={form.price_kind} onChange={e=>setForm({...form,price_kind:e.target.value})}><option value="">{t('assistant.pricing.declaration.unknown')}</option>{['fixed','rate','starting'].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
      <label>{t('assistant.pricing.declaration.unit')}<select required value={form.unit} onChange={e=>setForm({...form,unit:e.target.value})}><option value="">{t('assistant.pricing.declaration.unknown')}</option>{['job','hour','item','square_metre'].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
      {(['quantity','scope_key','scope_version','label','terms_key','terms_version','fraction_digits','registry_version'] as const).map(key=><label key={key}>{t(`assistant.pricing.declaration.fields.${key}`)}<input required maxLength={key==='label'?160:80} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}
      {(['labor','materials','tax','travel'] as const).map(key=><label key={key}>{t(`assistant.pricing.declaration.fields.${key}`)}<select required value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}><option value="">{t('assistant.pricing.declaration.unknown')}</option>{['included','excluded','not_applicable'].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>)}
      <button disabled={busy||!source} type="submit">{t('assistant.pricing.declaration.confirm')}</button>
    </form>{message&&<p role="status">{userMessageText(message)}</p>}
  </section>;
}
