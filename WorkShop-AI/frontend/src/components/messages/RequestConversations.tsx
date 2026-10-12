import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supportApi } from '../../api/support';
import { providerApi } from '../../api/provider';
import { useAuth } from '../../auth/AuthContext';
import type { Conversation } from '../../types/api';
import { userMessageText, type UserMessage } from '../../utils/errors';
import { useTranslation } from 'react-i18next';

export function RequestConversations({ requestId, asProvider = false }: { requestId: string; asProvider?: boolean }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [items, setItems] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<UserMessage | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null); setItems([]);
    void (async () => {
      try {
        const provider = asProvider ? (await providerApi.getCurrent()).provider : null;
        if (controller.signal.aborted) return;
        const all = await supportApi.listAll(controller.signal, revision > 0);
        if (controller.signal.aborted) return;
        setItems(all.filter((c) => c.serviceRequestId === requestId && (asProvider ? c.providerId === provider?.id : c.customerId === user?.id)));
      } catch (caught) { if (!controller.signal.aborted) setError({ error: caught }); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [requestId, asProvider, user?.id, revision]);
  return <section className="request-conversation" aria-label={t('messages.requestConversations.ariaLabel')}>
    <h3>{t('messages.requestConversations.title')}</h3>
    {loading ? <p role="status">{t('messages.requestConversations.checking')}</p> : error ? <div role="alert"><p>{userMessageText(error)}</p><button onClick={() => setRevision((n) => n + 1)}>{t('messages.requestConversations.retry')}</button></div> : items.length ?
      <ul>{items.map((c) => <li key={c.id}><Link to={`/${asProvider ? 'provider' : 'customer'}/messages/${c.id}`}>{t('messages.requestConversations.open', { ref: c.id.slice(0, 8) })}</Link></li>)}</ul> :
      <p>{asProvider ? t('messages.requestConversations.providerEmpty') : t('messages.requestConversations.customerEmpty')}</p>}
    {!loading && !error && <button type="button" className="link-button" onClick={() => setRevision((n) => n + 1)}>{t('messages.requestConversations.checkAgain')}</button>}
  </section>;
}
