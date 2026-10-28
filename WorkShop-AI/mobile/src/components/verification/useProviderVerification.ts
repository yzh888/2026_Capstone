import { useEffect, useRef, useState } from 'react';
import { businessErrors, emptyBusiness, isDirty, submissionBody, toBusinessBody, toForm, validateBusiness, verificationError, type ApplicationPage, type ApplicationSummary, type BusinessDetails, type BusinessField, type DocumentRecord, type SubmissionBody } from './verificationModel';
export interface VerificationApi {
 business(force?:boolean):Promise<{businessDetails:BusinessDetails|null}>;
 save(body:BusinessDetails):Promise<{businessDetails:BusinessDetails}>;
 list(page:number,limit:number,status?:'pending',force?:boolean):Promise<ApplicationPage>;
 submit(body:SubmissionBody):Promise<{submission:ApplicationSummary}>;
}
export function useProviderVerification(api:VerificationApi, accountId:string, providerId:string, documents:DocumentRecord[], onStatus:(status:string)=>void, profileDirty=false,submissionBlocked=false) {
 const [businessSaved,setBusinessSaved]=useState(false);
 const [saved,setSaved]=useState<BusinessDetails|null>(null),[form,setForm]=useState(emptyBusiness);
 const [businessReady,setBusinessReady]=useState(false),[latestReady,setLatestReady]=useState(false);
 const [businessError,setBusinessError]=useState(''),[applicationError,setApplicationError]=useState('');
 const [errors,setErrors]=useState<Partial<Record<BusinessField,string>>>({}),[notice,setNotice]=useState('');
 const [latest,setLatest]=useState<ApplicationSummary|null>(null),[history,setHistory]=useState<ApplicationPage|null>(null),[historyOpen,setHistoryOpen]=useState(false),[historyError,setHistoryError]=useState(''),[historyBusy,setHistoryBusy]=useState(false);
 const [open,setOpen]=useState(false),[selected,setSelected]=useState<string[]>([]),[replacements,setReplacements]=useState<Record<string,string>>({}),[used,setUsed]=useState<Set<string>>(()=>new Set());
 const [saving,setSaving]=useState(false),[submitting,setSubmitting]=useState(false),[uncertain,setUncertain]=useState(false);
 const epoch=useRef(0),saveLock=useRef(false),submitLock=useRef(false),readLocks=useRef(new Set<string>());
 const attempt=useRef<{previousId:string|null;startedAt:number;body:SubmissionBody}|null>(null);
 const statusRef=useRef(onStatus);statusRef.current=onStatus;
 const refreshBusiness=async(force=false)=>{
  const version=epoch.current;if(readLocks.current.has('business'))return;readLocks.current.add('business');setBusinessError('');
  try{const result=await api.business(force);if(epoch.current===version){setSaved(result.businessDetails);setForm(toForm(result.businessDetails));setBusinessReady(true);}}
  catch(error){if(epoch.current===version)setBusinessError(verificationError(error));}finally{if(epoch.current===version)readLocks.current.delete('business');}
 };
 const refreshLatest=async(force=false,pendingOnly=false)=>{
  const version=epoch.current;if(readLocks.current.has('application'))return;readLocks.current.add('application');setApplicationError('');setLatestReady(false);if(force&&!pendingOnly)setNotice('');
  try{const page=await api.list(1,1,pendingOnly?'pending':undefined,force);if(epoch.current!==version)return;
   const row=page.submissions[0]||null;if((!row&&page.pagination.total>0)||(row && (!row.id||!row.provider||typeof row.provider.verificationStatus!=='string'||row.providerId!==providerId||!['pending','verified','rejected'].includes(row.status)||(pendingOnly&&row.status!=='pending'))))throw new Error('Provider changed');if(!pendingOnly||row)setLatest(row);setLatestReady(true);if(row)statusRef.current(row.provider.verificationStatus);return row;
  }catch(error){if(epoch.current===version)setApplicationError(verificationError(error));}
  finally{if(epoch.current===version)readLocks.current.delete('application');}
 };
 useEffect(()=>{epoch.current++;readLocks.current=new Set();setBusinessReady(false);setLatestReady(false);setSaved(null);setForm(emptyBusiness());setLatest(null);setSelected([]);setReplacements({});setUsed(new Set());setOpen(false);setHistory(null);setHistoryOpen(false);setUncertain(false);setNotice('');setBusinessSaved(false);setErrors({});setBusinessError('');setApplicationError('');void refreshBusiness();void refreshLatest();const mountedEpoch=epoch.current;return()=>{epoch.current=mountedEpoch+1;};
 // Account and provider changes invalidate every consumer without changing shared clients.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[accountId,providerId]);
 const dirty=isDirty(form,saved)||profileDirty,pending=latest?.status==='pending';
 const save=async()=>{
  if(saveLock.current||submitting)return;const next=validateBusiness(form);setErrors(next);setBusinessSaved(false);if(Object.keys(next).length)return;
  saveLock.current=true;setSaving(true);setBusinessError('');const version=epoch.current;
  try{const result=await api.save(toBusinessBody(form));if(epoch.current===version){setSaved(result.businessDetails);setForm(toForm(result.businessDetails));setBusinessSaved(true);}}
  catch(error){if(epoch.current===version){setErrors(businessErrors(error));setBusinessError(verificationError(error));}}finally{saveLock.current=false;if(epoch.current===version)setSaving(false);}
 };
 const begin=()=>{
  setNotice('');setApplicationError('');
  if(!businessReady||!latestReady||submissionBlocked)return;
  const next=validateBusiness(form);setErrors(next);
  if(dirty){setNotice(profileDirty?'Save your profile changes before submitting an application.':'Save your business details before submitting an application.');return;}
  if(Object.keys(next).length){setNotice('Complete and save the required business details before submitting.');return;}
  if(pending||uncertain||saving||submitting)return;setOpen(true);
 };
 const checkUncertain=async()=>{
  const version=epoch.current;const row=await refreshLatest(true,true);if(epoch.current!==version)return;
  if(row){setUncertain(false);const isNew=!!attempt.current && row.id!==attempt.current.previousId && new Date(row.submittedAt).valueOf()>=attempt.current.startedAt-1000;setNotice(isNew?'A new pending application was found. Its documents cannot be confirmed from this list. Do not submit another application.':'An existing pending application was found. No new submission has been confirmed.');setOpen(false);}
  else setNotice('The submission result is still uncertain. Check the latest status before attempting another application.');
 };
 const submit=async()=>{
  if(submitLock.current||saving||uncertain||pending||!open||!businessReady||!latestReady||submissionBlocked)return;
  if(dirty||Object.keys(validateBusiness(form)).length){setApplicationError('Save complete business details before submitting.');return;}
  let body:SubmissionBody;try{body=submissionBody(selected,replacements,documents,providerId,used);}catch(error){setApplicationError((error as Error).message);return;}
  attempt.current={previousId:latest?.id||null,startedAt:Date.now(),body:{credentials:body.credentials.map(item=>({...item}))}};submitLock.current=true;setSubmitting(true);setApplicationError('');setNotice('');const version=epoch.current;
  try{const {submission}=await api.submit(body);if(epoch.current!==version)return;
   if(!submission?.id||submission.providerId!==providerId||!submission.provider||typeof submission.provider.verificationStatus!=='string'||!['pending','verified','rejected'].includes(submission.status)||!submission.submittedAt){setUncertain(true);await checkUncertain();return;}
   setLatest(submission);setLatestReady(true);statusRef.current(submission.provider.verificationStatus);setUsed(old=>new Set([...old,...selected]));setSelected([]);setReplacements({});setHistory(null);setHistoryOpen(false);setOpen(false);setNotice('Application submitted.');
  }catch(error){if(epoch.current!==version)return;const e=error as {status?:number|null;code?:string};setErrors(businessErrors(error));
   if(e.code==='VERIFICATION_ALREADY_PENDING'){const pendingRecord=await refreshLatest(true,true);if(pendingRecord){setOpen(false);setApplicationError('');}else{setUncertain(true);setApplicationError('A pending application was reported. Check the latest status before submitting again.');}}
   else if(e.status===undefined||e.status===null||e.status>=500){setUncertain(true);setNotice('The submission result is uncertain. Checking the latest pending application.');await checkUncertain();}
   else{setApplicationError(verificationError(error));if(e.code==='CREDENTIAL_ALREADY_SUBMITTED')setUsed(old=>new Set([...old,...selected]));}
  }finally{submitLock.current=false;if(epoch.current===version)setSubmitting(false);}
 };
 const loadHistory=async(page=1)=>{
  if(historyBusy||readLocks.current.has('history'))return;readLocks.current.add('history');setHistoryOpen(true);setHistoryBusy(true);setHistoryError('');const version=epoch.current;
  try{const result=await api.list(page,10);if(epoch.current===version)setHistory(result);}catch(error){if(epoch.current===version)setHistoryError(verificationError(error));}finally{if(epoch.current===version){readLocks.current.delete('history');setHistoryBusy(false);}}
 };
 return {form,saved,dirty,businessSaved,profileDirty,errors,notice,businessReady,latestReady,businessError,applicationError,latest,pending,history,historyOpen,historyError,historyBusy,open,selected,replacements,used,saving,submitting,uncertain,
 change:(field:BusinessField,value:string)=>{setBusinessSaved(false);setForm(old=>({...old,[field]:value}));setErrors(old=>({...old,[field]:undefined}));},save,begin,submit,
 toggle:(id:string)=>{if(submitting)return;setSelected(old=>old.includes(id)?old.filter(item=>item!==id):[...old,id]);},replace:(id:string,oldId:string)=>setReplacements(old=>({...old,[id]:oldId})),
 close:()=>{if(!submitLock.current)setOpen(false);},refreshBusiness:()=>void refreshBusiness(true),refreshLatest:()=>void refreshLatest(true),checkUncertain:()=>void checkUncertain(),loadHistory,closeHistory:()=>setHistoryOpen(false)};
}
