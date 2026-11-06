import i18n from '../../i18n';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { ProviderVerification } from './ProviderVerification';
import * as web from './verificationModel';
import {resolve} from 'node:path';
import { useAuth } from '../../auth/AuthContext';
import { clearApiCache,configureTokenStore } from '../../api/client';
import type { Credential,Location,ProviderProfile } from '../../types/api';
vi.mock('../../auth/AuthContext',()=>({useAuth:vi.fn()}));
const providerId='22222222-2222-4222-8222-222222222222',locationId='33333333-3333-4333-8333-333333333333';
const provider={id:providerId,userId:'owner',businessName:'Dedicated test provider',verificationStatus:'unverified'} as ProviderProfile;
const document={id:'44444444-4444-4444-8444-444444444444',providerId,credentialName:'Electrical licence',credentialTypeCode:'professional_licence',verificationStatus:'pending',expiryDate:null} as Credential;
const location={id:locationId,city:'Sydney',district:'Burwood',address:'Test location'} as Location;
const complete:web.BusinessDetails={entityType:'individual',commercialStatus:'non_merchant',legalName:'Pat Test',tradeName:null,registeredBrandName:null,taxOffice:null,taxNumber:null,mersisNumber:null,kepAddress:null,registeredLocationId:locationId};
const row=(status:web.ApplicationSummary['status']='pending'):web.ApplicationSummary=>({id:'55555555-5555-4555-8555-555555555555',providerId,status,submittedAt:new Date().toISOString(),reviewedAt:status==='pending'?null:new Date().toISOString(),rejectionReason:status==='rejected'?'Upload a clear new licence.':null,reviewNote:null,provider:{verificationStatus:status==='pending'?'verified':status}});
let business:web.BusinessDetails|null,latest:web.ApplicationSummary|null;const onStatus=vi.fn();
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
const bad=(code:string,status=409,details?:unknown)=>json({error:{code,message:'Internal business error',details}},status);
let handler:(path:string,options:RequestInit)=>Response|Promise<Response>;

function requestPath(input: RequestInfo | URL) {
  const url = new URL(String(input), 'http://test');
  return `${url.pathname}${url.search}`;
}

const fetchMock = vi.fn(
  (
    input: RequestInfo | URL,
    options: RequestInit = {},
  ) => handler(requestPath(input), options),
);

function normal(path:string,options:RequestInit){
 if(path==='/api/v1/providers/me/business-details'){
  if(options.method==='PUT'){business=JSON.parse(options.body as string);return json({businessDetails:business});}return json({businessDetails:business});
 }
 if(path==='/api/v1/providers/me/verification-submissions'&&options.method==='POST'){latest=row();return json({submission:latest});}
 if(path.startsWith('/api/v1/providers/me/verification-submissions?')){const q=new URL(path,'http://test').searchParams;return json({submissions:latest?[latest]:[],pagination:{page:Number(q.get('page')),limit:Number(q.get('limit')),total:latest?1:0,totalPages:latest?1:0}});}
 throw Error('Unexpected request '+path);
}
const calls=(method='GET')=>fetchMock.mock.calls.map(([path,o])=>[path,o||{}] as const).filter(([,o])=>(o.method||'GET')===method);
beforeEach(()=>{clearApiCache();configureTokenStore({getAccessToken:()=> 'test-token',getRefreshToken:()=>null,setSession:vi.fn(),clear:vi.fn()});vi.mocked(useAuth).mockReturnValue({user:{id:'owner'}} as ReturnType<typeof useAuth>);business=structuredClone(complete);latest=null;handler=normal;onStatus.mockClear();fetchMock.mockClear();vi.stubGlobal('fetch',fetchMock);});
afterEach(()=>{cleanup();clearApiCache();vi.unstubAllGlobals();});
function mount(docs=[document],strict=false){const element=<ProviderVerification provider={provider} credentials={docs} locations={[location]} onStatus={onStatus}/>;return render(strict?<StrictMode>{element}</StrictMode>:element);}
async function ready(){await screen.findByText('Upload your documents, then submit them for verification.');await screen.findByRole('button',{name:'Save'});}
async function choose(){await userEvent.click(screen.queryByRole('button',{name:'New submission'})||screen.getByRole('button',{name:'Submit for verification'}));const dialog=screen.getByRole('dialog');await userEvent.click(within(dialog).getByRole('checkbox'));return dialog;}

describe.each([['Web',web]] as const)('%s shared contract',(_,rules)=>{
 it.each(['non_merchant','esnaf','tacir'] as const)('requires exact legal fields for %s',status=>{
  const form=rules.toForm({...complete,commercialStatus:status});const errors=rules.validateBusiness(form);const needed=rules.requiredFields(status).filter(key=>!form[key]);expect(Object.keys(errors)).toEqual(needed);for(const key of needed)form[key]=key==='mersisNumber'?'1234567890123456':'Required value';expect(rules.validateBusiness(form)).toEqual({});
 });
 it('preserves all PUT keys and nullable optional values',()=>{const body=rules.toBusinessBody(rules.toForm(complete));expect(Object.keys(body)).toEqual([...rules.businessFields]);expect(body).toEqual(complete);expect(body.taxNumber).toBeNull();});
 it('validates empty details, MERSIS and enum/length rules',()=>{expect(Object.keys(rules.validateBusiness(rules.emptyBusiness()))).toEqual(['entityType','commercialStatus','legalName','registeredLocationId']);expect(rules.validateBusiness({...rules.toForm(complete),mersisNumber:'123'}).mersisNumber).toMatch(/16 digits/);expect(rules.validateBusiness({...rules.toForm(complete),legalName:'x'.repeat(201)}).legalName).toBeTruthy();});
 it('rejects zero, over-limit and repeated document IDs',()=>{expect(()=>rules.submissionBody([],{},[document],providerId,new Set())).toThrow(/at least one/);expect(()=>rules.submissionBody(Array(21).fill(document.id),{},[document],providerId,new Set())).toThrow(/20/);expect(()=>rules.submissionBody([document.id,document.id],{},[document],providerId,new Set())).toThrow(/only once/);});
 it('treats expiry today as valid and uses UTC across device offsets',()=>{const today=rules.verificationToday(new Date('2026-10-28T00:30:00+11:00'));expect(today).toBe('2026-10-27');expect(rules.documentProblem({...document,expiryDate:today},providerId,new Set(),today)).toBe('');expect(rules.documentProblem({...document,expiryDate:'2026-10-26'},providerId,new Set(),today)).toMatch(/expired/);});
 it('rejects known submitted, non-pending and foreign documents',()=>{expect(rules.documentProblem(document,providerId,new Set([document.id]))).toMatch(/already been submitted/);expect(rules.documentProblem({...document,verificationStatus:'verified'},providerId,new Set())).toMatch(/Only pending/);expect(rules.documentProblem(document,'other',new Set())).toMatch(/does not belong/);});
 it('sends replacement only when explicit and never permits duplicate replacements',()=>{const old={...document,id:'old',verificationStatus:'verified'},fresh={...document,id:'fresh'};expect(rules.submissionBody([document.id],{},[document,old],providerId,new Set())).toEqual({credentials:[{credentialId:document.id}]});expect(rules.submissionBody([document.id],{[document.id]:'old'},[document,old],providerId,new Set())).toEqual({credentials:[{credentialId:document.id,replacesCredentialId:'old'}]});expect(old.verificationStatus).toBe('verified');expect(()=>rules.submissionBody([document.id,fresh.id],{[document.id]:'old',[fresh.id]:'old'},[document,fresh,old],providerId,new Set())).toThrow(/different verified/);});
});
it('keeps the two platform rule and state-machine implementations identical',()=>{for(const name of ['verificationModel.ts','useProviderVerification.ts'])expect(readFileSync(resolve(process.cwd(),'src/components/verification',name),'utf8')).toBe(readFileSync(resolve(process.cwd(),'../mobile/src/components/verification',name),'utf8'));});
it('initializes with exactly two reads, no automatic selection/submission, and zero reads on open/cancel',async()=>{mount();await ready();expect(calls()).toHaveLength(2);await userEvent.click(screen.getByRole('button',{name:'Submit for verification'}));expect(screen.getByRole('checkbox')).not.toBeChecked();await userEvent.click(screen.getByRole('button',{name:'Cancel'}));expect(calls()).toHaveLength(2);expect(calls('POST')).toHaveLength(0);});
it('does not load another account provider details',()=>{vi.mocked(useAuth).mockReturnValue({user:{id:'different'}} as ReturnType<typeof useAuth>);mount();expect(fetchMock).not.toHaveBeenCalled();});
it('deduplicates StrictMode reads using the existing public client cache',async()=>{mount([document],true);await ready();expect(calls()).toHaveLength(2);});
it('saves one complete PUT and blocks application confirmation while dirty',async()=>{mount();await ready();fireEvent.change(screen.getByLabelText('Legal name *'),{target:{value:' New legal name '}});await userEvent.click(screen.getByRole('button',{name:'Submit for verification'}));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();const save=screen.getByRole('button',{name:'Save'});fireEvent.click(save);fireEvent.click(save);await screen.findByText('Business details saved.');expect(calls('PUT')).toHaveLength(1);expect(JSON.parse(calls('PUT')[0][1].body as string)).toEqual({...complete,legalName:'New legal name'});expect(calls('POST')).toHaveLength(0);});
it('maps backend field errors to actual business inputs',async()=>{handler=(path,o)=>o.method==='PUT'?bad('BUSINESS_DETAILS_INCOMPLETE',409,[{field:'legalName',message:'This field is required for verification.'}]):normal(path,o);mount();await ready();await userEvent.click(screen.getByRole('button',{name:'Save'}));expect(await screen.findByText('This field is required for verification.')).toBeInTheDocument();expect(screen.getByLabelText('Legal name *')).toHaveAttribute('aria-invalid','true');});
it('does not treat a failed application query as an empty history',async()=>{handler=(path,o)=>path.includes('verification-submissions?')?bad('ERROR',500):normal(path,o);mount();await screen.findByRole('alert');expect(screen.queryByText('Upload your documents, then submit them for verification.')).not.toBeInTheDocument();handler=normal;await userEvent.click(screen.getByRole('button',{name:'Try again'}));await ready();expect(calls()).toHaveLength(3);});
it('sends exactly one selected-document POST and uses actual provider status without additional GET',async()=>{mount();await ready();const dialog=await choose();const button=within(dialog).getByRole('button',{name:'Confirm submission'});fireEvent.click(button);fireEvent.click(button);await screen.findByText('Application submitted.');expect(calls('POST')).toHaveLength(1);expect(JSON.parse(calls('POST')[0][1].body as string)).toEqual({credentials:[{credentialId:document.id}]});expect(calls()).toHaveLength(2);expect(onStatus).toHaveBeenCalledWith('verified');expect(await screen.findByText('Your application is under review.')).toBeInTheDocument();});
it('blocks empty first applications locally',async()=>{mount();await ready();await userEvent.click(screen.getByRole('button',{name:'Submit for verification'}));await userEvent.click(screen.getByRole('button',{name:'Confirm submission'}));expect(await screen.findByText('Select at least one new document.')).toBeInTheDocument();expect(calls('POST')).toHaveLength(0);});
it('blocks a pending application even when provider remains verified',async()=>{latest=row();mount();await screen.findByText('Your application is under review.');expect(screen.getByRole('button',{name:'Pending review'})).toBeDisabled();expect(calls()).toHaveLength(2);});
it('shows rejection feedback, permits selecting newly uploaded documents, and preserves history',async()=>{latest=row('rejected');mount();await screen.findByText('Upload a clear new licence.');expect(screen.getByText('Review the feedback and update your details or documents before submitting again.')).toBeInTheDocument();const dialog=await choose();expect(within(dialog).getByRole('checkbox')).toBeChecked();expect(latest.status).toBe('rejected');expect(calls('POST')).toHaveLength(0);});
it('preserves rejected selection but lets it be removed when server says previously submitted',async()=>{handler=(path,o)=>o.method==='POST'?bad('CREDENTIAL_ALREADY_SUBMITTED'):normal(path,o);mount();await ready();const dialog=await choose();await userEvent.click(within(dialog).getByRole('button',{name:'Confirm submission'}));await screen.findByText('Upload new documents. Previously submitted document IDs cannot be reused.');expect(within(dialog).getByRole('checkbox')).toBeChecked();expect(within(dialog).getByRole('checkbox')).toBeEnabled();await userEvent.click(within(dialog).getByRole('checkbox'));expect(within(dialog).getByRole('checkbox')).not.toBeChecked();expect(calls('POST')).toHaveLength(1);});
it.each(['CREDENTIAL_FILE_UNAVAILABLE','CREDENTIAL_EXPIRED','PROVIDER_SUSPENDED','CREDENTIAL_NOT_AVAILABLE','CREDENTIAL_NOT_PENDING','INVALID_CREDENTIAL_REPLACEMENT','CREDENTIAL_REQUIRED'])('retains selection on %s without additional reads',async code=>{handler=(path,o)=>o.method==='POST'?bad(code):normal(path,o);mount();await ready();const dialog=await choose();await userEvent.click(within(dialog).getByRole('button',{name:'Confirm submission'}));await screen.findByText(web.verificationErrors[code]);expect(within(dialog).getByRole('checkbox')).toBeChecked();expect(calls('POST')).toHaveLength(1);expect(calls()).toHaveLength(2);});
it('synchronizes one pending read on a pending conflict',async()=>{handler=(path,o)=>{if(o.method==='POST'){latest=row();return bad('VERIFICATION_ALREADY_PENDING');}return normal(path,o);};mount();await ready();const dialog=await choose();await userEvent.click(within(dialog).getByRole('button',{name:'Confirm submission'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Pending review'})).toBeDisabled());expect(calls()).toHaveLength(3);expect(calls()[2][0]).toContain('status=pending');expect(calls('POST')).toHaveLength(1);});
it.each([null,500])('checks an uncertain %s outcome once without replaying POST or claiming success',async status=>{handler=(path,o)=>o.method==='POST'?(status===null?Promise.reject(new TypeError('Network')):bad('ERROR',500)):normal(path,o);mount();await ready();const dialog=await choose();await userEvent.click(within(dialog).getByRole('button',{name:'Confirm submission'}));await screen.findAllByText('The submission result is still uncertain. Check the latest status before attempting another application.');expect(calls()).toHaveLength(3);expect(calls('POST')).toHaveLength(1);expect(screen.queryByText('Application submitted.')).not.toBeInTheDocument();expect(within(dialog).getByRole('checkbox')).toBeChecked();expect(within(dialog).getByRole('button',{name:'Confirm submission'})).toBeDisabled();});
it('loads history on demand without fetching any application details or files',async()=>{latest=row('rejected');mount();await screen.findByText('Upload a clear new licence.');expect(calls()).toHaveLength(2);await userEvent.click(screen.getByRole('button',{name:'Application history'}));await screen.findByText('History shows application summaries only. Historical document details are not available.');await waitFor(()=>expect(calls()).toHaveLength(3));expect(calls()[2][0]).toContain('page=1&limit=10');expect(calls().every(([path])=>!String(path).includes('/admin/')&&!String(path).includes('/file'))).toBe(true);});
it('ignores stale business/application reads when the provider is unmounted',async()=>{let resolve!:(value:Response)=>void;handler=()=>new Promise<Response>(r=>{resolve=r;});const view=mount();view.unmount();await act(async()=>resolve(json({submissions:[row()],pagination:{page:1,limit:1,total:1,totalPages:1}})));expect(screen.queryByText('Application submitted.')).not.toBeInTheDocument();expect(calls('POST')).toHaveLength(0);});

it.each(['esnaf','tacir'] as const)('saves a complete %s business request with correct conditional fields',async status=>{
 mount();await ready();fireEvent.change(screen.getByLabelText('Commercial status'),{target:{value:status}});fireEvent.change(screen.getByLabelText('Trade name *'),{target:{value:'Pat Trade'}});fireEvent.change(screen.getByLabelText('KEP address *'),{target:{value:'pat@kep.test'}});
 if(status==='esnaf')fireEvent.change(screen.getByLabelText('Tax number *'),{target:{value:'12345'}});else fireEvent.change(screen.getByLabelText('MERSIS number *'),{target:{value:'1234567890123456'}});
 await userEvent.click(screen.getByRole('button',{name:'Save'}));await screen.findByText('Business details saved.');const body=JSON.parse(calls('PUT')[0][1].body as string);expect(Object.keys(body)).toEqual([...web.businessFields]);expect(body.commercialStatus).toBe(status);expect(body.registeredLocationId).toBe(locationId);expect(body.taxNumber).toBe(status==='esnaf'?'12345':null);expect(body.mersisNumber).toBe(status==='tacir'?'1234567890123456':null);
});

it('finds a newly pending record after a lost response but does not claim that its materials match',async()=>{
 handler=(path,o)=>{if(o.method==='POST'){latest=row();return Promise.reject(new TypeError('Lost response'));}return normal(path,o);};mount();await ready();const dialog=await choose();await userEvent.click(within(dialog).getByRole('button',{name:'Confirm submission'}));await screen.findByText('A new pending application was found. Its documents cannot be confirmed from this list. Do not submit another application.');expect(screen.queryByText('Application submitted.')).not.toBeInTheDocument();expect(calls('POST')).toHaveLength(1);expect(calls()).toHaveLength(3);expect(screen.getByRole('button',{name:'Check latest status'})).toBeEnabled();
});
it('does not permit another POST if a pending-conflict refresh fails',async()=>{
 let reads=0;handler=(path,o)=>o.method==='POST'?bad('VERIFICATION_ALREADY_PENDING'):path.includes('verification-submissions?')&&++reads>1?bad('ERROR',500):normal(path,o);mount();await ready();const dialog=await choose();await userEvent.click(within(dialog).getByRole('button',{name:'Confirm submission'}));await screen.findByText('A pending application was reported. Check the latest status before submitting again.');expect(within(dialog).getByRole('button',{name:'Confirm submission'})).toBeDisabled();expect(calls('POST')).toHaveLength(1);
});

it('requires saving unsaved public profile changes without any implicit PUT or POST',async()=>{
 render(<ProviderVerification provider={provider} profileDirty credentials={[document]} locations={[location]} onStatus={onStatus}/>);await ready();await userEvent.click(screen.getByRole('button',{name:'Submit for verification'}));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(screen.getAllByText('Save your profile changes before submitting an application.').length).toBeGreaterThan(0);expect(calls('PUT')).toHaveLength(0);expect(calls('POST')).toHaveLength(0);
});

it('keeps the previous reviewed application when an uncertain pending-only lookup is empty',async()=>{
 latest=row('rejected');handler=(path,o)=>o.method==='POST'?bad('ERROR',500):path.includes('status=pending')?json({submissions:[],pagination:{page:1,limit:1,total:0,totalPages:0}}):normal(path,o);mount();await screen.findByText('Upload a clear new licence.');const dialog=await choose();await userEvent.click(within(dialog).getByRole('button',{name:'Confirm submission'}));await screen.findAllByText('The submission result is still uncertain. Check the latest status before attempting another application.');expect(screen.getByText('Upload a clear new licence.')).toBeInTheDocument();expect(screen.queryByText('Upload your documents, then submit them for verification.')).not.toBeInTheDocument();expect(calls('POST')).toHaveLength(1);expect(calls()).toHaveLength(3);
});

it('uses one necessary pending read when a successful response omits required summary fields',async()=>{
 handler=(path,o)=>{if(o.method==='POST'){latest=row();return json({submission:{id:latest.id,providerId,status:'pending'}});}return normal(path,o);};mount();await ready();const dialog=await choose();await userEvent.click(within(dialog).getByRole('button',{name:'Confirm submission'}));await screen.findByText('A new pending application was found. Its documents cannot be confirmed from this list. Do not submit another application.');expect(calls('POST')).toHaveLength(1);expect(calls()).toHaveLength(3);expect(screen.queryByText('Application submitted.')).not.toBeInTheDocument();expect(screen.getByRole('button',{name:'Pending review'})).toBeDisabled();
});


it('keeps legal-save success local, clears it on edit, and does not read again', async () => {
 mount(); await screen.findByDisplayValue('Pat Test');
 fireEvent.click(screen.getByRole('button',{name:'Save'}));
 const status=await screen.findByText('Business details saved.');
 expect(screen.getByRole('button',{name:'Save'}).parentElement).toContainElement(status);
 expect(status).toHaveAttribute('role','status');
 expect(calls('PUT')).toHaveLength(1);expect(calls()).toHaveLength(2);
 fireEvent.change(screen.getByDisplayValue('Pat Test'),{target:{value:'New legal name'}});
 expect(screen.queryByText('Business details saved.')).not.toBeInTheDocument();
});
it('shows Turkish legal-save feedback through the existing catalogue',async()=>{
 await i18n.changeLanguage('tr');
 try {mount();await screen.findByDisplayValue('Pat Test');fireEvent.click(screen.getByRole('button',{name:'Kaydet'}));expect(await screen.findByText('İşletme bilgileri kaydedildi.')).toHaveAttribute('role','status');}
 finally {await i18n.changeLanguage('en');}
});

it('retains legal input and shows a local failure without success, reload or automatic retry',async()=>{
 handler=(path,o)=>o.method==='PUT'?bad('VALIDATION_ERROR',400):normal(path,o);
 mount();await ready();fireEvent.change(screen.getByLabelText('Legal name *'),{target:{value:'Retained legal name'}});fireEvent.click(screen.getByRole('button',{name:'Save'}));
 await waitFor(()=>expect(window.document.querySelector('.business-save-feedback [role="alert"]')).toBeInTheDocument());
 expect(screen.getByLabelText('Legal name *')).toHaveValue('Retained legal name');expect(screen.queryByText('Business details saved.')).not.toBeInTheDocument();expect(calls('PUT')).toHaveLength(1);expect(calls()).toHaveLength(2);
});


it.each(['pending','verified','rejected'] as const)('renders the actual %s application result and corresponding action after a fresh load',async status=>{
 latest=row(status);mount();await screen.findByText(latest.id);
 const label=status==='pending'?'Pending review':status==='verified'?'Approved':'Rejected';
 expect(screen.getByText(label,{selector:'.status-chip'})).toHaveClass(status);
 expect(screen.getByRole('button',{name:status==='pending'?'Pending review':'New submission'})).toHaveProperty('disabled',status==='pending');
 expect(screen.getByText('Application ID')).toBeInTheDocument();expect(screen.getByText('Submitted')).toBeInTheDocument();expect(screen.getByText('Reviewed')).toBeInTheDocument();
 expect(calls()).toHaveLength(2);expect(calls('POST')).toHaveLength(0);
 if(status!=='pending')expect(screen.queryByText('Your application is under review.')).not.toBeInTheDocument();
});
it('does not invent a missing rejection reason',async()=>{latest={...row('rejected'),rejectionReason:null};mount();await screen.findByRole('button',{name:'New submission'});expect(screen.queryByText('Rejection reason')).not.toBeInTheDocument();expect(screen.getByText('Rejected',{selector:'.status-chip'})).toBeInTheDocument();});
it('refreshes a pending result once and restores the new-submission action from the response',async()=>{
 latest=row();mount();await screen.findByRole('button',{name:'Pending review'});latest=row('verified');fireEvent.click(screen.getByRole('button',{name:'Check latest status'}));
 expect(await screen.findByRole('button',{name:'New submission'})).toBeEnabled();expect(screen.queryByText('Your application is under review.')).not.toBeInTheDocument();expect(calls()).toHaveLength(3);expect(calls('POST')).toHaveLength(0);
});
it('opens New submission locally then creates a new pending ID without editing the reviewed application',async()=>{
 const previous=row('rejected');latest=previous;const newId='66666666-6666-4666-8666-666666666666';
 handler=(path,o)=>{if(o.method==='POST'){latest={...row(),id:newId};return json({submission:latest});}if(path.includes('limit=10'))return json({submissions:[latest,previous],pagination:{page:1,limit:10,total:2,totalPages:1}});return normal(path,o);};
 mount();await screen.findByRole('button',{name:'New submission'});const before=fetchMock.mock.calls.length;const dialog=await choose();expect(fetchMock).toHaveBeenCalledTimes(before);
 fireEvent.click(within(dialog).getByRole('button',{name:'Confirm submission'}));await screen.findByRole('button',{name:'Pending review'});expect(screen.getByText(newId)).toBeInTheDocument();expect(screen.queryByText(previous.id)).not.toBeInTheDocument();expect(previous.status).toBe('rejected');expect(calls('POST')).toHaveLength(1);expect(JSON.parse(calls('POST')[0][1].body as string)).toEqual({credentials:[{credentialId:document.id}]});expect(calls()).toHaveLength(2);
 fireEvent.click(screen.getByRole('button',{name:'Application history'}));expect(await screen.findByText(previous.id)).toBeInTheDocument();
});
it('blocks unknown application status without inventing a result',async()=>{latest={...row(),status:'unknown'} as never;mount();await screen.findByRole('alert');expect(screen.getByRole('button',{name:'Submit for verification'})).toBeDisabled();expect(window.document.querySelector('.status-chip')).not.toBeInTheDocument();expect(calls('POST')).toHaveLength(0);});
it('keeps a suspended provider blocked with an explanation',async()=>{latest=row('verified');render(<ProviderVerification provider={{...provider,verificationStatus:'suspended'}} credentials={[document]} locations={[location]} onStatus={onStatus}/>);await screen.findByText('This provider is suspended and cannot submit an application.');expect(screen.getByRole('button',{name:'New submission'})).toBeDisabled();expect(calls('POST')).toHaveLength(0);});
it('translates the new result and action labels to Turkish',async()=>{await i18n.changeLanguage('tr');try{latest=row('verified');mount();expect(await screen.findByRole('button',{name:'Yeni başvuru'})).toBeEnabled();expect(screen.getByText('Onaylandı',{selector:'.status-chip'})).toBeInTheDocument();}finally{await i18n.changeLanguage('en');}});

it('hides the previous result and blocks submission when a manual status check fails',async()=>{
 latest=row();mount();await screen.findByRole('button',{name:'Pending review'});handler=(path,o)=>path.includes('verification-submissions?')?bad('ERROR',500):normal(path,o);fireEvent.click(screen.getByRole('button',{name:'Check latest status'}));await screen.findByRole('alert');expect(window.document.querySelector('.status-chip')).not.toBeInTheDocument();expect(screen.getByRole('button',{name:'Pending review'})).toBeDisabled();expect(calls()).toHaveLength(3);expect(calls('POST')).toHaveLength(0);
});
it('blocks a known inactive account with the backend restriction explanation',async()=>{vi.mocked(useAuth).mockReturnValue({user:{id:'owner',accountStatus:'inactive'}} as ReturnType<typeof useAuth>);mount();await screen.findByText('An active provider account is required to submit an application.');await ready();expect(screen.getByRole('button',{name:'Submit for verification'})).toBeDisabled();expect(calls('POST')).toHaveLength(0);});


it('switches verification labels while preserving legal input and review feedback', async () => {
  latest = row('rejected'); mount(); await screen.findByDisplayValue('Pat Test'); await screen.findByText('Upload a clear new licence.');
  fireEvent.change(screen.getByLabelText('Legal name *'), { target: { value: 'Saved business draft' } });
  const reads = calls().length;
  await act(() => i18n.changeLanguage('tr'));
  try {
    expect(screen.getByRole('heading', { name: 'İşletme bilgileri' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('Saved business draft')).toBeInTheDocument();
    expect(screen.getByText('Upload a clear new licence.')).toBeInTheDocument();
    expect(calls()).toHaveLength(reads); expect(calls('PUT')).toHaveLength(0); expect(calls('POST')).toHaveLength(0);
  } finally { await act(() => i18n.changeLanguage('en')); }
});
