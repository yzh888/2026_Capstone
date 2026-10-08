import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { providerApi } from '../api/provider';
import { serviceRequestsApi } from '../api/serviceRequests';
import { CustomerActivityHeader } from '../components/CustomerActivityHeader';
import type { Pagination, ReferenceRequest } from '../types/api';
import { messageForError } from '../utils/errors';

type ReferenceScope = 'sent' | 'received';

const statusLabels: Record<ReferenceRequest['status'], string> = {
  pending: 'Pending',
  accepted: 'Accepted',
  declined: 'Declined',
  answered: 'Answered',
};

export function CustomerReferencesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const scope: ReferenceScope = searchParams.get('scope') === 'received' ? 'received' : 'sent';
  const requestedId = searchParams.get('id');
  const [page, setPage] = useState(1);
  const [references, setReferences] = useState<ReferenceRequest[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [providerNames, setProviderNames] = useState<Map<string, string>>(new Map());
  const [selectedId, setSelectedId] = useState<string | null>(requestedId);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    setPage(1);
    setSelectedId(requestedId);
  }, [scope, requestedId]);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setError('');
    void serviceRequestsApi.listReferenceRequests(scope, page, 20)
      .then(async (result) => {
        const providerIds = [...new Set(result.referenceRequests.map((item) => item.providerId))];
        const providerResults = await Promise.allSettled(
          providerIds.map((providerId) => providerApi.getPublic(providerId)),
        );
        if (!active) return;
        setReferences(result.referenceRequests);
        setPagination(result.pagination);
        setProviderNames(new Map(providerIds.flatMap((providerId, index) => {
          const providerResult = providerResults[index];
          return providerResult.status === 'fulfilled'
            ? [[providerId, providerResult.value.provider.businessName] as const]
            : [];
        })));
        setStatus('ready');
      })
      .catch((caught) => {
        if (!active) return;
        setError(messageForError(caught));
        setStatus('error');
      });
    return () => { active = false; };
  }, [scope, page]);

  const replaceReference = (updated: ReferenceRequest) => {
    setReferences((current) => current.map((item) => item.id === updated.id ? updated : item));
  };

  const decide = async (reference: ReferenceRequest, decision: 'accepted' | 'declined') => {
    if (busyId) return;
    setBusyId(reference.id);
    setError('');
    try {
      const result = await serviceRequestsApi.decideReferenceRequest(reference.id, decision);
      replaceReference(result.referenceRequest);
      setSelectedId(reference.id);
    } catch (caught) {
      setError(messageForError(caught));
    } finally {
      setBusyId(null);
    }
  };

  const respond = async (reference: ReferenceRequest) => {
    const responseText = replyDrafts[reference.id]?.trim();
    if (!responseText || busyId) return;
    setBusyId(reference.id);
    setError('');
    try {
      const result = await serviceRequestsApi.respondReferenceRequest(reference.id, responseText);
      replaceReference(result.referenceRequest);
      setReplyDrafts((current) => ({ ...current, [reference.id]: '' }));
    } catch (caught) {
      setError(messageForError(caught));
    } finally {
      setBusyId(null);
    }
  };

  const changeScope = (nextScope: ReferenceScope) => {
    setSearchParams({ scope: nextScope });
  };

  return <main className="request-page"><div className="request-shell">
    <CustomerActivityHeader />
    <div className="reference-scope-tabs" role="tablist" aria-label="Reference request type">
      <button type="button" role="tab" aria-selected={scope === 'sent'} onClick={() => changeScope('sent')}>Sent</button>
      <button type="button" role="tab" aria-selected={scope === 'received'} onClick={() => changeScope('received')}>Received</button>
    </div>

    {error ? <p className="error" role="alert">{error}</p> : null}
    {status === 'loading' ? <section className="request-state" aria-live="polite">Loading references…</section> : null}
    {status === 'error' ? <section className="request-state request-state--error"><h2>References unavailable</h2><p>Try opening this page again.</p></section> : null}
    {status === 'ready' && references.length === 0 ? <section className="request-state">
      <span className="request-state-icon" aria-hidden="true">R</span>
      <h2>{scope === 'sent' ? 'No references requested yet' : 'No reference requests received'}</h2>
      <p>{scope === 'sent' ? 'Open one of your service requests to ask a previous customer.' : 'Requests sent to you will appear here.'}</p>
    </section> : null}

    {status === 'ready' && references.length > 0 ? <div className="reference-list">
      {references.map((reference) => {
        const expanded = selectedId === reference.id;
        const busy = busyId === reference.id;
        return <article className="reference-card" key={reference.id}>
          <header>
            <div><p className="business-kicker">{scope === 'sent' ? 'Sent reference' : 'Reference request'}</p><h2>{providerNames.get(reference.providerId) ?? 'Service provider'}</h2></div>
            <span className={`status-chip ${reference.status}`}>{statusLabels[reference.status]}</span>
          </header>
          <p className="reference-message">{reference.requestMessage || 'No specific question was included.'}</p>
          <div className="reference-card-meta">
            <time dateTime={reference.createdAt}>{new Date(reference.createdAt).toLocaleString()}</time>
            <button className="link-button" type="button" aria-expanded={expanded} onClick={() => setSelectedId(expanded ? null : reference.id)}>{expanded ? 'Hide details' : 'View details'}</button>
          </div>
          {expanded ? <div className="reference-card-details">
            {scope === 'sent' ? <>
              {reference.status === 'pending' ? <p>Waiting for a previous customer to accept or decline.</p> : null}
              {reference.status === 'accepted' ? <p>A previous customer accepted and can now submit a response.</p> : null}
              {reference.status === 'declined' ? <p>The previous customer declined this request.</p> : null}
              {reference.status === 'answered' ? <div><strong>Previous customer response</strong><p className="reference-message">{reference.responseText}</p></div> : null}
              {reference.serviceRequestId ? <Link className="secondary-action" to={`/customer/requests/${reference.serviceRequestId}`}>View service request</Link> : null}
            </> : <>
              {reference.status === 'pending' ? <div className="reference-card-actions">
                <button className="quote-reject-button" type="button" disabled={busy} onClick={() => void decide(reference, 'declined')}>{busy ? 'Saving…' : 'Decline'}</button>
                <button className="primary-action" type="button" disabled={busy} onClick={() => void decide(reference, 'accepted')}>{busy ? 'Saving…' : 'Accept'}</button>
              </div> : null}
              {reference.status === 'accepted' ? <form className="reference-response-form" onSubmit={(event) => { event.preventDefault(); void respond(reference); }}>
                <label htmlFor={`reference-response-${reference.id}`}>Your response</label>
                <textarea id={`reference-response-${reference.id}`} maxLength={5000} required value={replyDrafts[reference.id] ?? ''} onChange={(event) => setReplyDrafts((current) => ({ ...current, [reference.id]: event.target.value }))} />
                <button className="primary-action" type="submit" disabled={busy || !(replyDrafts[reference.id]?.trim())}>{busy ? 'Submitting…' : 'Submit response'}</button>
              </form> : null}
              {reference.status === 'declined' ? <p>You declined this request.</p> : null}
              {reference.status === 'answered' ? <div><strong>Your response</strong><p className="reference-message">{reference.responseText}</p></div> : null}
            </>}
          </div> : null}
        </article>;
      })}
    </div> : null}

    {status === 'ready' && pagination && pagination.totalPages > 1 ? <nav className="request-pagination" aria-label="Reference pages">
      <button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
      <span>Page {page} of {pagination.totalPages}</span>
      <button type="button" disabled={page >= pagination.totalPages} onClick={() => setPage((current) => current + 1)}>Next</button>
    </nav> : null}
  </div></main>;
}
