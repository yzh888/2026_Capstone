import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supportApi } from '../../api/support';
import { providerApi } from '../../api/provider';
import { useAuth } from '../../auth/AuthContext';
import type { Conversation } from '../../types/api';
import { messageForError } from '../../utils/errors';

export function RequestConversations({ requestId, asProvider = false, createdConversation }: { requestId: string; asProvider?: boolean; createdConversation?: Conversation | null }) {
  const { user } = useAuth();
  const [items, setItems] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setItems([]);
    void (async () => {
      try {
        const provider = asProvider ? (await providerApi.getCurrent()).provider : null;
        if (controller.signal.aborted) return;
        const all = await supportApi.listAll(controller.signal, revision > 0);
        if (controller.signal.aborted) return;
        const matching = all.filter((c) => c.serviceRequestId === requestId && (asProvider ? c.providerId === provider?.id : c.customerId === user?.id));
        const returnedConversationMatches = createdConversation?.serviceRequestId === requestId
          && (asProvider ? createdConversation.providerId === provider?.id : createdConversation.customerId === user?.id);
        if (returnedConversationMatches && createdConversation && !matching.some((item) => item.id === createdConversation.id)) matching.unshift(createdConversation);
        setItems(matching);
      } catch (caught) { if (!controller.signal.aborted) setError(messageForError(caught)); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [requestId, asProvider, user?.id, revision, createdConversation]);
  return <section className="request-conversation" aria-label="Request conversations">
    <h3>Private conversations</h3>
    {loading ? <p role="status">Checking conversations…</p> : error ? <div role="alert"><p>{error}</p><button onClick={() => setRevision((n) => n + 1)}>Retry conversations</button></div> : items.length ?
      <ul>{items.map((c) => <li key={c.id}><Link to={`/${asProvider ? 'provider' : 'customer'}/messages/${c.id}`}>Open conversation · {c.id.slice(0, 8)}</Link></li>)}</ul> :
      <p>{asProvider ? 'The customer has not started a conversation for this request.' : 'No conversations are linked to this request.'}</p>}
    {!loading && !error && <button type="button" className="link-button" onClick={() => setRevision((n) => n + 1)}>Check again</button>}
  </section>;
}
