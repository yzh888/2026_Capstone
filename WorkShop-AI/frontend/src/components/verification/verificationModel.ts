// Kept identical on Web and native Mobile: the existing backend is authoritative.
export const businessFields = ['entityType', 'commercialStatus', 'legalName', 'tradeName', 'registeredBrandName', 'taxOffice', 'taxNumber', 'mersisNumber', 'kepAddress', 'registeredLocationId'] as const;
export type BusinessField = typeof businessFields[number];
export type BusinessForm = Record<BusinessField, string>;
export type BusinessDetails = { entityType: 'individual' | 'legal_entity'; commercialStatus: 'non_merchant' | 'esnaf' | 'tacir' } & Record<Exclude<BusinessField, 'entityType' | 'commercialStatus'>, string | null>;
export interface ApplicationSummary { id: string; providerId: string; status: 'pending' | 'verified' | 'rejected'; submittedAt: string; reviewedAt: string | null; rejectionReason: string | null; reviewNote: string | null; provider: { verificationStatus: string } }
export interface ApplicationPage { submissions: ApplicationSummary[]; pagination: { page: number; limit: number; total: number; totalPages: number } }
export interface DocumentRecord { id: string; providerId: string; credentialName: string | null; credentialTypeCode: string; verificationStatus: string; expiryDate: string | null; originalFilename?: string | null }
export interface SubmissionBody { credentials: { credentialId: string; replacesCredentialId?: string }[] }
export const labels: Record<BusinessField, string> = { entityType: 'Entity type', commercialStatus: 'Commercial status', legalName: 'Legal name', tradeName: 'Trade name', registeredBrandName: 'Registered brand name', taxOffice: 'Tax office', taxNumber: 'Tax number', mersisNumber: 'MERSIS number', kepAddress: 'KEP address', registeredLocationId: 'Registered location' };
export const entities = { individual: 'Individual', legal_entity: 'Legal entity' };
// Keep the backend's legal categories; do not equate these to company size.
export const commercialStatuses = { non_merchant: 'Non-merchant', esnaf: 'Esnaf', tacir: 'Tacir' };
export const emptyBusiness = (): BusinessForm => Object.fromEntries(businessFields.map(field => [field, ''])) as BusinessForm;
export const toForm = (details: BusinessDetails | null): BusinessForm => Object.fromEntries(businessFields.map(field => [field, details?.[field] || ''])) as BusinessForm;
export const toBusinessBody = (form: BusinessForm): BusinessDetails => Object.fromEntries(businessFields.map(field => [field, form[field].trim() || null])) as BusinessDetails;
export const requiredFields = (status: string): BusinessField[] => status === 'esnaf' ? ['legalName','tradeName','taxNumber','kepAddress','registeredLocationId'] : status === 'tacir' ? ['legalName','tradeName','mersisNumber','kepAddress','registeredLocationId'] : ['legalName','registeredLocationId'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validateBusiness(form: BusinessForm, certification = true) {
 const errors: Partial<Record<BusinessField,string>> = {};
 if (!(Object.keys(entities).includes(form.entityType))) errors.entityType = 'Select an entity type.';
 if (!(Object.keys(commercialStatuses).includes(form.commercialStatus))) errors.commercialStatus = 'Select a commercial status.';
 const limits = { legalName:200,tradeName:200,registeredBrandName:200,taxOffice:160,taxNumber:32,kepAddress:320 };
 for (const [key,max] of Object.entries(limits)) if(form[key as BusinessField].trim().length>max) errors[key as BusinessField] = `Use ${max} characters or fewer.`;
 if(form.mersisNumber.trim() && !/^\d{16}$/.test(form.mersisNumber.trim())) errors.mersisNumber='MERSIS number must contain 16 digits.';
 if(form.registeredLocationId && !uuid.test(form.registeredLocationId)) errors.registeredLocationId='Select an available location.';
 if(certification) for(const field of requiredFields(form.commercialStatus)) if(!form[field].trim()) errors[field]='This field is required for verification.';
 return errors;
}
export const isDirty = (form: BusinessForm, saved: BusinessDetails | null) => !saved || JSON.stringify(toBusinessBody(form)) !== JSON.stringify(toBusinessBody(toForm(saved)));
// CURRENT_DATE on the configured database is UTC; device timezone must not move expiry dates.
export const verificationToday = (now = new Date()) => now.toISOString().slice(0,10);
export function documentProblem(doc: DocumentRecord, providerId: string, used: ReadonlySet<string>, today = verificationToday()) {
 if(doc.providerId!==providerId) return 'This document does not belong to this provider.';
 if(used.has(doc.id)) return 'Upload a new document. This document has already been submitted.';
 if(doc.verificationStatus!=='pending') return 'Only pending documents can be selected.';
 if(doc.expiryDate && doc.expiryDate < today) return 'This document has expired. Upload a valid document.';
 return '';
}
export function submissionBody(ids: string[], replacements: Record<string,string>, docs: DocumentRecord[], providerId: string, used: ReadonlySet<string>, today = verificationToday()): SubmissionBody {
 if(ids.length<1) throw Error('Select at least one new document.');
 if(ids.length>20) throw Error('Select no more than 20 documents.');
 if(new Set(ids.map(id=>id.toLowerCase())).size!==ids.length) throw Error('Select each document only once.');
 const oldIds=new Set<string>();
 return {credentials:ids.map(credentialId=>{
  const doc=docs.find(item=>item.id===credentialId);if(!doc) throw Error('Check the selected documents again.');
  const problem=documentProblem(doc,providerId,used,today);if(problem) throw Error(problem);
  const replacesCredentialId=replacements[credentialId];
  if(!replacesCredentialId) return {credentialId};
  const old=docs.find(item=>item.id===replacesCredentialId);
  if(!old || old.providerId!==providerId || old.verificationStatus!=='verified' || credentialId===replacesCredentialId || oldIds.has(replacesCredentialId)) throw Error('Select a different verified document to replace.');
  oldIds.add(replacesCredentialId);return {credentialId,replacesCredentialId};
 })};
}
export const verificationErrors: Record<string,string> = {
 BUSINESS_DETAILS_INCOMPLETE:'Complete and save the required business details before submitting.', VERIFICATION_ALREADY_PENDING:'Your application is under review.', PROVIDER_SUSPENDED:'This provider is suspended and cannot submit an application.', CREDENTIAL_NOT_AVAILABLE:'Check the selected documents again.', CREDENTIAL_NOT_PENDING:'A selected document is no longer pending and cannot be submitted.', CREDENTIAL_ALREADY_SUBMITTED:'Upload new documents. Previously submitted document IDs cannot be reused.', CREDENTIAL_EXPIRED:'Upload a valid document. A selected document has expired.', CREDENTIAL_FILE_UNAVAILABLE:'Upload the document again. Its file is unavailable.', INVALID_CREDENTIAL_REPLACEMENT:'Select a different verified document to replace.', CREDENTIAL_ALREADY_REPLACED:'This verified document has already been replaced. Choose another document.', CREDENTIAL_REQUIRED:'Select at least one eligible new document.', INVALID_REGISTERED_LOCATION:'Select an available registered location.'
};
export function verificationError(error: unknown) {
 const e=error as {code?:string;status?:number};
 if(e.status===401) return 'Your session has expired. Please sign in again.';
 if(e.status===403) return 'You do not have permission to perform this action.';
 if(e.status===429) return 'Too many requests. Wait before trying again.';
 return verificationErrors[e.code||''] || 'Unable to complete this request. Please try again.';
}
export function businessErrors(error: unknown) {
 const items=(error as {details?:{details?:unknown}})?.details?.details;
 const result:Partial<Record<BusinessField,string>>={};
 if(Array.isArray(items)) for(const item of items){const field=String(item.field||'').split('.').pop() as BusinessField;if(businessFields.includes(field))result[field]=item.message || 'Check this field.';}
 if((error as {code?:string}).code==='INVALID_REGISTERED_LOCATION') result.registeredLocationId='Select an available registered location.';
 return result;
}

// A pending application is always the latest: the backend disallows creating another while pending.
export function applicationAction(application: ApplicationSummary | null) {
 return application?.status === 'pending' ? 'pending' : application ? 'newSubmission' : 'submit';
}
