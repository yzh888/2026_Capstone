import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { adminVerificationsApi, verificationDecision, type VerificationSubmission, type VerificationStatus } from '../api/adminVerifications';
import { ApiError } from '../api/client';
import { providerApi } from '../api/provider';
import { useAuth } from '../auth/AuthContext';
import { Modal } from '../components/Modal';
import { formatLocale } from '../i18n';
import { verificationText as v } from '../utils/adminVerificationText';
import { AdminOtherCredentialRecords, CredentialDetails, PageHeader, StatusChip, credentialDate } from './AdminPages';
import { AdminCredentialFile } from './AdminCredentialFile';
import './adminVerification.css';
export { verificationText } from '../utils/adminVerificationText';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function positive(value: string | null, fallback: number, max = Number.MAX_SAFE_INTEGER) { const n = Number(value); return Number.isSafeInteger(n) && n > 0 && n <= max ? n : fallback; }
function timestamp(value: string | null) {
  if (!value) return '—'; const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat(formatLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
function reviewError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 404) return v('Verification application not found.');
    if (error.status === 403) return v('You do not have permission to review verification applications.');
    if (error.status === 401) return v('Your session has expired. Please sign in again.');
    if (error.status === 429) return v('Too many requests. Wait for the cooldown before trying again.');
    if (['VALIDATION_ERROR', 'PROVIDER_SUSPENDED', 'BUSINESS_DETAILS_INCOMPLETE', 'VERIFICATION_INCOMPLETE', 'CREDENTIAL_EXPIRED', 'CREDENTIAL_FILE_UNAVAILABLE', 'CREDENTIAL_NOT_PENDING', 'CREDENTIAL_STATE_CHANGED', 'PROVIDER_STATE_CHANGED', 'VERIFICATION_SNAPSHOT_REQUIRED', 'BUSINESS_DETAILS_CHANGED', 'CREDENTIAL_ALREADY_REPLACED', 'CREDENTIAL_NOT_AVAILABLE', 'INVALID_CREDENTIAL_REPLACEMENT'].includes(error.code)) return (Array.isArray(error.details?.details) ? error.details.details.map(item => item.message).join(' ') : '') || error.message;
  }
  return v('Unable to complete this request. Check your connection and try again.');
}
function ApplicationStatus({ status }: { status: VerificationStatus }) { return <span className={`status-chip ${status}`}>{status === 'verified' ? v('Approved') : status === 'rejected' ? v('Rejected') : v('Pending')}</span>; }
function Fact({ label, children }: { label: string; children: ReactNode }) { return <div><dt>{v(label)}</dt><dd>{children ?? '—'}</dd></div>; }
function ReadState({ loading, error, retry, application = false }: { loading: boolean; error: string; retry: () => void; application?: boolean }) {
  if (loading) return <p className="admin-state" role="status">{v('Loading current records…')}</p>;
  if (!error) return null;
  return <div className="admin-state admin-state--error" role="alert">{application && <p>{v('Unable to load the verification application.')}</p>}<p>{error}</p><button type="button" className="admin-secondary-action" onClick={retry}>{v('Try again')}</button></div>;
}
function useVerificationRead<T>(key: string, read: (signal: AbortSignal, force: boolean) => Promise<T>) {
  const latest = useRef(read); latest.current = read;
  const controller = useRef<AbortController | null>(null);
  const [state, setState] = useState<{ key: string; data?: T; loading: boolean; error: unknown }>({ key, loading: !!key, error: null });
  const load = async (force = false) => {
    if (!key || controller.current) return undefined;
    const current = new AbortController(); controller.current = current;
    setState(previous => ({ key, data: previous.key === key ? previous.data : undefined, loading: true, error: null }));
    try { const data = await latest.current(current.signal, force); if (!current.signal.aborted) { setState({ key, data, loading: false, error: null }); return data; } }
    catch (error) { if (!current.signal.aborted) setState(previous => ({ ...previous, key, loading: false, error })); }
    finally { if (controller.current === current) controller.current = null; }
    return undefined;
  };
  useEffect(() => { void load(); return () => { controller.current?.abort(); controller.current = null; }; /* Every request parameter and the account are in key. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const current = state.key === key ? state : { key, loading: !!key, data: undefined, error: null };
  return { ...current, error: current.error ? reviewError(current.error) : '', load, replace: (data: T) => setState({ key, data, loading: false, error: null }) };
}

// Old review URLs never render an independent review interface.
export function LegacyVerificationList() {
  const [search] = useSearchParams(); const providerId = search.get('providerId') || '';
  return <Navigate replace to={UUID.test(providerId) ? `/admin/credentials?${new URLSearchParams({ providerId })}` : '/admin/providers'} />;
}
export function LegacyVerificationDetail() {
  const { submissionId = '' } = useParams(); const [search] = useSearchParams(); const providerId = search.get('providerId') || '';
  return <Navigate replace to={UUID.test(providerId) ? `/admin/credentials?${new URLSearchParams({ providerId, ...(UUID.test(submissionId) ? { submissionId } : {}) })}` : '/admin/providers'} />;
}

export function ProviderCredentialsWorkspace() {
  useTranslation();
  const { user } = useAuth(); const [search] = useSearchParams();
  const providerId = search.get('providerId')?.trim() || '', submissionId = search.get('submissionId')?.trim() || '';
  return <CredentialsForSelection key={`${user?.id}:${providerId}:${submissionId}`} accountId={user?.id || ''} providerId={providerId} submissionId={submissionId} search={search} />;
}
function CredentialsForSelection({ accountId, providerId, submissionId, search }: { accountId: string; providerId: string; submissionId: string; search: URLSearchParams }) {
  const valid = (!providerId || UUID.test(providerId)) && (!submissionId || UUID.test(submissionId));
  const selection = useVerificationRead(valid && providerId && !submissionId ? `${accountId}:select:${providerId}` : '', (signal, force) => adminVerificationsApi.selectForProvider(providerId, signal, force));
  const selectedId = submissionId || selection.data?.submissionId || '';
  const details = useVerificationRead(valid && providerId && selectedId ? `${accountId}:verification:${selectedId}` : '', (signal, force) => adminVerificationsApi.detail(selectedId, signal, force));
  const resolvedProvider = providerId;
  // Initial reads reuse the existing client's authenticated cache/flight. A
  // signal on explicit retry bypasses that cache; late consumers are ignored.
  const profile = useVerificationRead(valid && resolvedProvider ? `${accountId}:provider:${resolvedProvider}` : '', (signal, force) => providerApi.getAdminProfile(resolvedProvider, force ? signal : undefined));
  const mismatch = !!details.data && details.data.submission.providerId !== resolvedProvider;
  const fromDetails = search.get('from') === 'provider-details';
  const list = new URLSearchParams();
  if (search.has('listPage')) list.set('page', String(positive(search.get('listPage'), 1)));
  for (const [from, to] of [['listQ', 'q'], ['listOperationalStatus', 'operationalStatus'], ['listAccountStatus', 'accountStatus'], ['listVerificationStatus', 'verificationStatus']]) if (search.get(from)) list.set(to, search.get(from)!);
  const backUrl = fromDetails && providerId ? `/admin/providers/${encodeURIComponent(providerId)}${list.size ? `?${list}` : ''}` : `/admin/providers${list.size ? `?${list}` : ''}`;
  const provider = profile.data?.provider;
  const noApplication = !submissionId && !!selection.data && !selection.data.submissionId;
  return <main className="admin-page"><div className="admin-shell admin-verification admin-credentials">
    <PageHeader eyebrow={v('Admin workspace')} title={v('Provider credentials')} copy={v('View provider information, review the selected verification application and inspect certificate materials.')} />
    <Link className="admin-secondary-action" to={backUrl}>{fromDetails ? v('Back to provider details') : v('Back to provider list')}</Link>
    {!valid ? <p role="alert">{v('The provider or application ID is invalid.')}</p> : !providerId ? <p className="admin-state">{v('Please select a provider from the provider list.')}</p> : <>
      <section aria-label={v('Current provider information')}><ReadState loading={profile.loading} error={profile.error} retry={() => void profile.load(true)} />
        {provider && <article className="admin-record-card"><h2>{provider.businessName}</h2><p>{v('Current profile information')}</p><p>{provider.profileDescription || v('No business description provided.')}</p><dl className="admin-facts"><Fact label="Provider ID">{provider.id}</Fact><Fact label="Experience (years)">{provider.experienceYears}</Fact><Fact label="Current provider verification status"><StatusChip status={!mismatch && details.data ? details.data.submission.provider.verificationStatus : provider.verificationStatus} /></Fact></dl></article>}
      </section>
      <ReadState loading={selection.loading || details.loading} error={selection.error || details.error} retry={() => void (selection.error ? selection.load(true) : details.load(true))} application />
      {mismatch ? <p role="alert">{v('This application does not belong to the selected provider. Review is disabled.')}</p> : details.data && <VerificationApplication key={selectedId} records={details} />}
      {noApplication && <section className="admin-record-card"><h2>{v('Verification application')}</h2><p>{v('No pending verification application.')}</p></section>}
      {resolvedProvider && !mismatch && (details.data || noApplication || details.error || selection.error) && <AdminOtherCredentialRecords applicationUnavailable={!details.data && !noApplication} providerId={resolvedProvider} excludeIds={details.data?.submission.credentials.map(item => item.id) || []} />}
    </>}
  </div></main>;
}

type SubmissionRead = ReturnType<typeof useVerificationRead<{ submission: VerificationSubmission }>>;
function VerificationApplication({ records }: { records: SubmissionRead }) {
  const submission = records.data!.submission, id = submission.id;
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);
  const [reason, setReason] = useState('');
  const [validation, setValidation] = useState(false), [actionError, setActionError] = useState<unknown>(null), [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false), [needsCheck, setNeedsCheck] = useState(false);
  const lock = useRef(false), active = useRef(true), resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { if (notice === 'Verification approved.' || notice === 'Verification rejected.') resultHeading.current?.focus(); }, [notice]);
  const checkLatest = async () => {
    const result = await records.load(true); if (!active.current || !result) return false;
    setNeedsCheck(false); setActionError('');
    setNotice(result.submission.status === 'pending' ? 'The latest status has been loaded. This application is still pending.' : 'This application has already been reviewed. The latest status has been loaded.');
    if (result.submission.status !== 'pending') setDecision(null); return result.submission;
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (lock.current || needsCheck || records.loading || !decision || submission.status !== 'pending') return;
    const body = verificationDecision(decision, reason, ''); setValidation(true); if (!body) return;
    lock.current = true; setBusy(true); setActionError(''); setNotice('');
    try {
      const result = await adminVerificationsApi.decide(id, body); if (!active.current) return;
      if (!result.submission || result.submission.id !== id || !Array.isArray(result.submission.credentials) || !result.submission.provider || !result.submission.businessDetailsSource) {
        setNeedsCheck(true); if (!await checkLatest()) setActionError('Check the latest status before trying again.'); return;
      }
      records.replace(result); setDecision(null); setNeedsCheck(false); setNotice(body.decision === 'approve' ? 'Verification approved.' : 'Verification rejected.');
    } catch (error) {
      if (!active.current) return;
      const conflict = error instanceof ApiError && error.status === 409;
      const uncertain = !(error instanceof ApiError) || error.status === null || error.status >= 500;
      if (conflict || uncertain) {
        setNeedsCheck(true); setActionError(conflict ? error : 'The result is uncertain. Checking the latest application status. Your input has been kept.');
        const latest = await checkLatest();
        if (latest) { if (conflict && active.current && latest.status === 'pending') setActionError(error); }
        else if (active.current) setActionError('Check the latest status before trying again. Your input has been kept.');
      } else setActionError(error);
    } finally { lock.current = false; if (active.current) setBusy(false); }
  };
  const close = () => { if (!lock.current) { setDecision(null); setValidation(false); } };
  const reasonEmpty = validation && decision === 'reject' && !reason.trim(), reasonLong = validation && decision === 'reject' && reason.trim().length > 2000;
  const open = (next: 'approve' | 'reject') => { setDecision(next); setValidation(false); setActionError(''); };
  const business = submission.businessDetails;
  const actionErrorText = typeof actionError === 'string' ? v(actionError) : actionError ? reviewError(actionError) : '';
  return <>
    <section className="admin-record-card" aria-label={v('Verification application')}><h2 ref={resultHeading} tabIndex={-1}>{v('Verification application')}</h2><p>{submission.provider.businessName}</p><dl className="admin-facts"><Fact label="Application ID">{id}</Fact><Fact label="Submitted">{timestamp(submission.submittedAt)}</Fact><Fact label="Application status"><ApplicationStatus status={submission.status} /></Fact><Fact label="Contact name (current account)">{submission.provider.ownerDisplayName}</Fact><Fact label="Contact email (current account)">{submission.provider.ownerEmail}</Fact></dl>
      {notice && <p role="status">{v(notice)}</p>}{actionErrorText && !decision && <p role="alert">{actionErrorText}</p>}
      {(needsCheck || records.error) && <button type="button" className="admin-secondary-action" disabled={busy || records.loading} onClick={() => void checkLatest()}>{v('Check latest status')}</button>}
      {submission.status === 'pending' ? <div className="verification-actions"><button type="button" className="admin-primary-action" disabled={busy || needsCheck || records.loading || !!records.error} onClick={() => open('approve')}>{v('Approve')}</button><button type="button" className="admin-secondary-action verification-reject" disabled={busy || needsCheck || records.loading || !!records.error} onClick={() => open('reject')}>{v('Reject')}</button></div> : <><p>{v('This application has already been reviewed.')}</p><dl className="admin-facts"><Fact label="Reviewer">{submission.reviewerDisplayName || submission.reviewedByUserId}</Fact><Fact label="Reviewer user ID">{submission.reviewedByUserId}</Fact><Fact label="Reviewed at">{timestamp(submission.reviewedAt)}</Fact><Fact label="Review note">{submission.reviewNote}</Fact><Fact label="Reason for rejection">{submission.rejectionReason}</Fact></dl></>}
    </section>
    <section className="admin-record-card" aria-label={v('Application business information')}><h2>{submission.businessDetailsSource === 'submission_snapshot' ? v('Information submitted with this application') : v('Current profile information')}</h2>
      {submission.businessDetailsSource === 'current_legacy' && <p className="verification-source">{v('This legacy application has no submission-time snapshot. The information shown is current profile information.')}</p>}
      <p>{submission.provider.profileDescription || v('No business description provided.')}</p><dl className="admin-facts"><Fact label="Business name">{submission.provider.businessName}</Fact><Fact label="Experience (years)">{submission.provider.experienceYears}</Fact>{submission.snapshotCapturedAt && <Fact label="Snapshot captured">{timestamp(submission.snapshotCapturedAt)}</Fact>}
      {business && [['Entity type', business.entityType], ['Commercial status', business.commercialStatus], ['Legal name', business.legalName], ['Trade name', business.tradeName], ['Registered brand', business.registeredBrandName], ['Tax office', business.taxOffice], ['Tax number', business.taxNumber], ['MERSIS number', business.mersisNumber], ['KEP address', business.kepAddress], ['Registered location ID', business.registeredLocationId]].map(([label, value]) => <Fact key={label} label={label!}>{value}</Fact>)}
      </dl>{!business && <p>{v('No business details are available for this application.')}</p>}
    </section>
    <section aria-label={v('Application materials')}><h2>{v('Materials linked to this application')}</h2><p>{v('Certificate status is separate from the application and provider verification statuses.')}</p>
      {!submission.credentials.length && <p>{v('No certificates are linked to this application.')}</p>}
      {submission.credentials.map(credential => <article className="admin-record-card" key={credential.id}><h3>{credential.credentialName || credential.credentialTypeCode}</h3><dl className="admin-facts"><Fact label="Certificate ID">{credential.id}</Fact><Fact label="Type">{credential.credentialTypeCode}</Fact><Fact label="Certificate status"><StatusChip status={credential.verificationStatus} /></Fact><Fact label="Issuer">{credential.issuer}</Fact><Fact label="Certificate number">{credential.credentialNumber}</Fact><Fact label="Issued">{credentialDate(credential.issueDate)}</Fact><Fact label="Expires">{credentialDate(credential.expiryDate)}</Fact><Fact label="Verified at">{timestamp(credential.verifiedAt)}</Fact><Fact label="Certificate rejection reason">{credential.rejectionReason}</Fact><Fact label="File name">{credential.originalFilename}</Fact><Fact label="File type">{credential.mimeType}</Fact><Fact label="File size (bytes)">{credential.sizeBytes}</Fact></dl>
        {credential.replacesCredential && <div className="verification-replacement"><h4>{v('Replaces certificate')}</h4><p>{credential.replacesCredential.credentialName || credential.replacesCredential.credentialTypeCode} · {credential.replacesCredential.id}</p><p>{v('Replaced certificate status')}: <StatusChip status={credential.replacesCredential.verificationStatus} /></p></div>}
        <CredentialDetails credential={credential} />{credential.originalFilename?.trim() ? <AdminCredentialFile providerId={submission.providerId} credential={credential} /> : <p>{v('No accessible material is recorded for this certificate.')}</p>}
      </article>)}
    </section>
    {decision && submission.status === 'pending' && <Modal title={decision === 'approve' ? v('Approve verification?') : v('Reject verification?')} description={`${submission.provider.businessName} · ${v('Application ID')}: ${id}`} closeLabel={v('Close dialog')} busy={busy} onClose={close} footer={<><button type="button" className="admin-secondary-action" disabled={busy} onClick={close}>{v('Cancel')}</button>{needsCheck ? <button type="button" className="admin-primary-action" disabled={busy || records.loading} onClick={() => void checkLatest()}>{v('Check latest status')}</button> : <button type="submit" form="verification-decision" className="admin-primary-action" disabled={busy || records.loading || !!records.error}>{busy ? v('Submitting…') : decision === 'approve' ? v('Confirm approval') : v('Confirm rejection')}</button>}</>}>
      <form id="verification-decision" onSubmit={event => void submit(event)} noValidate>
        {decision === 'reject' && <div className="verification-field"><label htmlFor="verification-reason">{v('Reason for rejection')}</label><textarea id="verification-reason" placeholder={v('Explain why this application is being rejected.')} required rows={4} value={reason} disabled={busy || needsCheck} aria-invalid={!!(reasonEmpty || reasonLong)} aria-describedby="verification-reason-help" onChange={e => setReason(e.target.value)} /><span id="verification-reason-help" role={reasonEmpty || reasonLong ? 'alert' : undefined}>{reasonEmpty ? v('Enter a reason for rejection.') : reasonLong ? v('The reason must be 2,000 characters or fewer.') : v('Required. 1–2000 characters after trimming spaces.')}</span></div>}

        {notice && <p role="status">{v(notice)}</p>}{actionErrorText && <p role="alert">{actionErrorText}</p>}{records.error && <p role="alert">{records.error}</p>}
      </form>
    </Modal>}
  </>;
}
