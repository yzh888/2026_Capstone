import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { Credential, Location, ProviderProfile } from '../../types/api';
import { useAuth } from '../../auth/AuthContext';
import { Modal } from '../Modal';
import { providerVerificationApi } from '../../api/providerVerification';
import { useProviderVerification } from './useProviderVerification';
import { applicationAction, businessFields, commercialStatuses, documentProblem, entities, labels, requiredFields, type ApplicationSummary, type BusinessField } from './verificationModel';
import i18n, { formatLocale } from '../../i18n';
import './verification.css';
export function verificationCopy(message:string) { const key=message.replace(/[^A-Za-z0-9]+/g,'_').replace(/^_|_$/g,'');return i18n.t(`profile.verification.${key}`,{defaultValue:message}); }
const v=verificationCopy;
function date(value:string|null) {if(!value)return '—';const d=new Date(value);return Number.isNaN(d.valueOf())?'—':new Intl.DateTimeFormat(formatLocale(),{dateStyle:'medium',timeStyle:'short'}).format(d);}
function Application({value}:{value:ApplicationSummary}) {const {t}=useTranslation();return <article className="verification-summary"><dl><div><dt>{v('Application ID')}</dt><dd>{value.id}</dd></div><div><dt>{v('Application status')}</dt><dd><span role="status" className={`status-chip ${value.status}`}>{t(`profile.verificationUi.${value.status}`)}</span></dd></div><div><dt>{v('Submitted')}</dt><dd>{date(value.submittedAt)}</dd></div><div><dt>{v('Reviewed')}</dt><dd>{date(value.reviewedAt)}</dd></div></dl>{value.rejectionReason&&<><strong>{v('Rejection reason')}</strong><p>{value.rejectionReason}</p></>}{value.reviewNote&&<><strong>{v('Review note')}</strong><p>{value.reviewNote}</p></>}</article>;}
export function ProviderVerification(props:{provider:ProviderProfile;credentials:Credential[];locations:Location[];onStatus:(status:string)=>void;profileDirty?:boolean}) {
 const {user}=useAuth();if(!user?.id||user.id!==props.provider.userId)return null;return <VerificationForm key={`${user?.id}:${props.provider.id}`} {...props} accountId={user?.id||''}/>;
}
function VerificationForm({provider,credentials,locations,onStatus,accountId,profileDirty=false}:{provider:ProviderProfile;credentials:Credential[];locations:Location[];onStatus:(status:string)=>void;accountId:string;profileDirty?:boolean}) {
 const {t}=useTranslation();
 const {user}=useAuth();
 const suspended=provider.verificationStatus==='suspended';
 const inactive=!!user?.accountStatus&&user.accountStatus!=='active';
 const blocked=suspended||inactive;
 const m=useProviderVerification(providerVerificationApi,accountId,provider.id,credentials,onStatus,profileDirty,blocked);
 useEffect(()=>{if(!m.open){const field=businessFields.find(key=>m.errors[key]);if(field)document.getElementById(`verification-${field}`)?.focus();}},[m.errors,m.open]);
 const frozen=m.saving||m.submitting||m.open;
 const fields=businessFields.filter(field=>!['entityType','commercialStatus','registeredLocationId'].includes(field));
 const options=(field:BusinessField,values:Record<string,string>)=><label>{v(labels[field])}<select aria-label={v(labels[field])} id={`verification-${field}`} value={m.form[field]} disabled={frozen} onChange={e=>m.change(field,e.target.value)} aria-invalid={!!m.errors[field]} aria-describedby={m.errors[field]?`verification-error-${field}`:undefined}><option value="">{v('Select an option')}</option>{Object.entries(values).map(([value,label])=><option key={value} value={value}>{v(label)}</option>)}</select>{m.errors[field]&&<span className="error" role="alert" id={`verification-error-${field}`}>{v(m.errors[field]!)}</span>}</label>;
 return <div className="provider-verification">
  <section className="business-card"><h2>{v('Business details')}</h2><p>{v('Legal details for verification are separate from your public business profile.')}</p>
   {m.businessError&&!m.businessReady&&<div role="alert"><p>{v(m.businessError)}</p>{!m.businessReady&&<button type="button" onClick={m.refreshBusiness}>{v('Try again')}</button>}</div>}
   {!m.businessReady&&!m.businessError&&<p role="status">{v('Loading business details…')}</p>}
   {m.businessReady&&<form className="verification-business-form" onSubmit={e=>{e.preventDefault();void m.save();}} noValidate>
    {options('entityType',entities)}{options('commercialStatus',commercialStatuses)}
    {fields.map(field=><label key={field}>{v(labels[field])}{requiredFields(m.form.commercialStatus).includes(field)&&' *'}<input aria-label={`${v(labels[field])}${requiredFields(m.form.commercialStatus).includes(field)?' *':''}`} id={`verification-${field}`} value={m.form[field]} disabled={frozen} onChange={e=>m.change(field,e.target.value)} aria-invalid={!!m.errors[field]} aria-describedby={m.errors[field]?`verification-error-${field}`:undefined}/>{m.errors[field]&&<span id={`verification-error-${field}`} className="error" role="alert">{v(m.errors[field]!)}</span>}</label>)}
    <label>{v('Registered location')} *<select aria-label={`${v('Registered location')} *`} id="verification-registeredLocationId" value={m.form.registeredLocationId} disabled={frozen} onChange={e=>m.change('registeredLocationId',e.target.value)} aria-invalid={!!m.errors.registeredLocationId} aria-describedby={m.errors.registeredLocationId?'verification-location-error':undefined}><option value="">{v('Select a location')}</option>{m.form.registeredLocationId&&!locations.some(item=>item.id===m.form.registeredLocationId)&&<option value={m.form.registeredLocationId}>{v('Saved registered location')}</option>}{locations.map(item=><option key={item.id} value={item.id}>{[item.city,item.district,item.address].filter(Boolean).join(' · ')}</option>)}</select>{m.errors.registeredLocationId&&<span id="verification-location-error" role="alert" className="error">{v(m.errors.registeredLocationId)}</span>}</label>
    {!locations.length&&<p>{v('Add a location using the existing service area editor, then select it here.')}</p>}
    <div className="business-save-feedback" aria-busy={m.saving}>
     <button type="submit" className="primary" disabled={frozen}>{t(m.saving?'profile.saveFeedback.saving':'profile.saveFeedback.save')}</button>
     {m.businessSaved&&<p role="status" className="success">{t('profile.saveFeedback.businessSaved')}</p>}
     {m.businessError&&<p role="alert" className="error">{v(m.businessError)}</p>}
    </div>
    {m.dirty&&<p>{v(m.profileDirty?'Save your profile changes before submitting an application.':'Save your business details before submitting an application.')}</p>}
   </form>}
  </section>
  <section className="business-card"><h2>{v('Verification')}</h2><p>{v('Provider verification status')}: {v(provider.verificationStatus)}</p>
   {!m.latestReady&&!m.applicationError&&<p role="status">{v('Loading applications…')}</p>}
   {m.applicationError&&!m.open&&<p className="error" role="alert">{v(m.applicationError)}</p>}
   {!m.latestReady&&m.applicationError&&<button type="button" onClick={m.refreshLatest}>{v('Try again')}</button>}
   {m.latestReady&&!m.latest&&!m.uncertain&&<p>{v('Upload your documents, then submit them for verification.')}</p>}
   {m.latestReady&&m.latest&&<Application value={m.latest}/>}
   {m.latestReady&&m.pending&&<><p>{v('Your application is under review.')}</p>{!m.uncertain&&<button type="button" className="secondary-action" disabled={m.submitting} onClick={m.refreshLatest}>{v('Check latest status')}</button>}</>}
   {m.latestReady&&m.latest?.status==='rejected'&&<p>{v('Review the feedback and update your details or documents before submitting again.')}</p>}
   {m.notice&&<p role="status">{v(m.notice)}</p>}
   {blocked&&<p role="status">{t(suspended?'profile.verificationUi.suspended':'profile.verificationUi.inactive')}</p>}
   {m.uncertain?<button type="button" className="secondary-action" disabled={m.submitting} onClick={m.checkUncertain}>{v('Check latest status')}</button>:<button type="button" className="primary" onClick={m.begin} disabled={!m.businessReady||!m.latestReady||m.pending||m.saving||m.submitting||m.open||blocked}>{t(`profile.verificationUi.${applicationAction(m.latest)}`)}</button>}
   <button type="button" className="secondary-action" aria-expanded={m.historyOpen} onClick={()=>m.historyOpen?m.closeHistory():void m.loadHistory(1)}>{v('Application history')}</button>
   {m.historyOpen&&<div><p>{v('History shows application summaries only. Historical document details are not available.')}</p>{m.historyBusy&&<p role="status">{v('Loading applications…')}</p>}{m.historyError&&<div role="alert"><p>{v(m.historyError)}</p><button type="button" onClick={()=>void m.loadHistory(m.history?.pagination.page||1)}>{v('Try again')}</button></div>}{m.history?.submissions.map(item=><Application key={item.id} value={item}/>)}{m.history&&!m.history.submissions.length&&<p>{v('No applications yet.')}</p>}{m.history&&<div className="verification-actions"><button type="button" disabled={m.historyBusy||m.history.pagination.page<=1} onClick={()=>void m.loadHistory(m.history!.pagination.page-1)}>{v('Previous')}</button><span>{m.history.pagination.page} / {Math.max(1,m.history.pagination.totalPages)}</span><button type="button" disabled={m.historyBusy||m.history.pagination.page>=m.history.pagination.totalPages} onClick={()=>void m.loadHistory(m.history!.pagination.page+1)}>{v('Next')}</button></div>}</div>}
  </section>
  {m.open&&<Modal title={v('Select documents')} description={provider.businessName} closeLabel={v('Close dialog')} busy={m.submitting} onClose={m.close} footer={<><button type="button" className="secondary-action" onClick={m.close} disabled={m.submitting}>{v('Cancel')}</button><button type="button" className="primary" onClick={()=>void m.submit()} disabled={m.submitting||m.uncertain}>{m.submitting?v('Submitting…'):v('Confirm submission')}</button></>}>
   <p>{v('Your saved business details and selected documents will be submitted for review.')}</p><p><strong>{m.saved?.legalName}</strong> · {v(commercialStatuses[m.saved!.commercialStatus])}</p>{m.saved&&requiredFields(m.saved.commercialStatus).length>2&&<dl className="verification-summary">{requiredFields(m.saved.commercialStatus).filter(field=>!['legalName','registeredLocationId'].includes(field)).map(field=><div key={field}><dt>{v(labels[field])}</dt><dd>{m.saved?.[field]}</dd></div>)}</dl>}<p>{v('Registered location')}: {locations.find(item=>item.id===m.saved?.registeredLocationId)?.city||v('Saved registered location')}</p>
   {credentials.some(doc=>doc.verificationStatus==='verified')&&<p>{v('Replacement eligibility is checked by the server. Existing verification remains unchanged while an application is pending.')}</p>}<p>{v('Selected documents')}: {m.selected.length} / 20</p><p>{v('Choose from the documents loaded on this page.')}</p><p>{v('Only pending documents can be selected. The server checks file availability and previous submissions.')}</p>
   {!credentials.length&&<p>{v('Upload a new document before submitting.')}</p>}
   {credentials.map(doc=>{const problem=documentProblem(doc,provider.id,m.used);const selected=m.selected.includes(doc.id);return <div className="verification-document" key={doc.id}><label><input type="checkbox" checked={selected} disabled={m.submitting||m.uncertain||(!selected&&!!problem)||(!selected&&m.selected.length>=20)} onChange={()=>m.toggle(doc.id)}/><span><strong>{doc.credentialName||doc.credentialTypeCode}</strong><small>{doc.credentialTypeCode} · {v(doc.verificationStatus)} · {v('Expires')}: {doc.expiryDate||'—'}</small></span></label>{problem&&<p>{v(problem)}</p>}{selected&&credentials.some(old=>old.id!==doc.id&&old.verificationStatus==='verified')&&<label>{v('Replace a verified document (optional)')}<select value={m.replacements[doc.id]||''} disabled={m.submitting||m.uncertain} onChange={e=>m.replace(doc.id,e.target.value)}><option value="">{v('Do not replace a document')}</option>{credentials.filter(old=>old.id!==doc.id&&old.verificationStatus==='verified').map(old=><option key={old.id} value={old.id}>{old.credentialName||old.credentialTypeCode}</option>)}</select></label>}</div>;})}
   {m.applicationError&&<p className="error" role="alert">{v(m.applicationError)}</p>}{m.uncertain&&<><p role="status">{v(m.notice)}</p><button type="button" disabled={m.submitting} onClick={m.checkUncertain}>{v('Check latest status')}</button></>}
  </Modal>}
 </div>;
}
