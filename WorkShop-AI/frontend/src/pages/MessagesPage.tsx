import { useCallback, useEffect, useLayoutEffect, useRef, useState, useMemo, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { supportApi } from '../api/support';
import { providerApi } from '../api/provider';
import { serviceRequestsApi } from '../api/serviceRequests';
import { bookingsApi } from '../api/bookings';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import type { Conversation, Message, Notification } from '../types/api';
import type { LayoutOutletContext } from '../components/Layout';
import { TranslatableError, userMessageText, type UserMessage } from '../utils/errors';
import { useTranslation } from 'react-i18next';
import i18n, { formatLocale } from '../i18n';
import '../messages.css';

import { io, type Socket } from 'socket.io-client';
import { readTokens } from '../auth/storage';


export function mergeMessages(current: Message[], incoming: Message[]) {
  return [...new Map([...current, ...incoming].map((message) => [message.id, message])).values()]
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.id.localeCompare(b.id));
}
interface ConversationView extends Conversation { providerName?: string; requestSummary?: string; canViewRequest?: boolean }
const time = (value: string) => new Date(value).toLocaleString(formatLocale());
function partner(c: ConversationView, userId: string) {
  return c.customerId === userId
    ? c.providerName || i18n.t('messages.partner.provider')
    : c.customerDisplayName || i18n.t('messages.partner.customer');
}

// function identity(c: Conversation, userId: string) {
//   return c.customerId === userId ? 'You are the customer · Service provider' : 'You are the service provider · Customer';
// }

// One request cycle at a time; abort on hide/unmount, resume immediately on return.
// function useVisibleRefresh(load: (signal: AbortSignal) => Promise<void>, revision: number, intervalMs = 60000) {
//   useEffect(() => {
//     if (intervalMs <= 0) {
//       const controller = new AbortController();
//       void load(controller.signal);
//       return () => controller.abort();
//     }
//     let controller: AbortController | undefined;
//     let timer: ReturnType<typeof setTimeout> | undefined;
//     let stopped = false;
//     const run = async () => {
//       if (stopped || document.hidden) return;
//       const cycle = new AbortController(); controller = cycle;
//       await load(cycle.signal);
//       if (!stopped && !cycle.signal.aborted && !document.hidden) timer = setTimeout(run, intervalMs);
//     };
//     const visibility = () => {
//       controller?.abort(); clearTimeout(timer);
//       if (!document.hidden) void run();
//     };
//     void run(); document.addEventListener('visibilitychange', visibility);
//     return () => { stopped = true; controller?.abort(); clearTimeout(timer); document.removeEventListener('visibilitychange', visibility); };
//   }, [load, revision, intervalMs]);
// }
function useRefresh(load: (signal: AbortSignal) => Promise<void>, revision: number) {
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, revision]);
}

export function MessagesPage() {
  const { user } = useAuth();
  const { conversationId } = useParams();
  const location = useLocation();
  const [params] = useSearchParams();
  const workspace = location.pathname.startsWith('/provider/') ? 'provider' : 'customer';
  const isNew = location.pathname === '/customer/messages/new';
  if (!user) return null;
  return <MessagesWorkspace key={`${user.id}:${workspace}`} userId={user.id} canStart={workspace === 'customer' && user.roles.includes('customer')} workspace={workspace}
    conversationId={conversationId} providerId={isNew ? params.get('providerId') || undefined : undefined}
    requestId={isNew ? params.get('serviceRequestId') || undefined : undefined} isNew={isNew} />;
}

function MessagesWorkspace({ userId, canStart, workspace, conversationId, providerId, requestId, isNew }: {
  userId: string; canStart: boolean; workspace: 'customer' | 'provider'; conversationId?: string; providerId?: string; requestId?: string; isNew: boolean;
}) {
  const { t } = useTranslation();
  const [conversations, setConversations] = useState<ConversationView[]>([]);
  const [pages, setPages] = useState(1);
  const [ownProviderId, setOwnProviderId] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<UserMessage | null>(null);
  const [revision, setRevision] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState<Notification[]>([]);
  const attemptedRead = useRef(new Set<string>());
  const attemptedConversation = useRef<string | undefined>(undefined);
  const outletContext = useOutletContext<LayoutOutletContext | undefined>();
  const setHasUnreadConversations = outletContext?.setHasUnreadConversations;

  const { refresh: refreshAuth } = useAuth();

  const socket = useMemo(
    () =>
      io({
        autoConnect: false,
        reconnection: true,
        auth: (done) => {
          done({
            token: readTokens()?.accessToken ?? null,
          });
        },
      }),
    [userId],
  );

  //real-time chat
  useEffect(() => {
    let stopped = false;
    let refreshing = false;

    const reconnectWithFreshToken = async () => {
      if (refreshing || stopped) return;

      refreshing = true;
      try {
        await refreshAuth();
        if (!stopped) socket.connect();
      } catch {
        // AuthContext/API client clean invaild login status
      } finally {
        refreshing = false;
      }
    };

    const refreshConversationList = () => {
      setRevision((value) => value + 1);
    };

    const handleConnectError = (error: Error) => {
      if (error.message === 'INVALID_ACCESS_TOKEN') {
        void reconnectWithFreshToken();
      }
    };

    const handleDisconnect = (reason: string) => {
      // break connection auto
      if (reason === 'io server disconnect') {
        void reconnectWithFreshToken();
      }
    };

    socket.on('connect', refreshConversationList);
    socket.on('message:new', refreshConversationList);
    socket.on('conversation:created', refreshConversationList);
    socket.on('connect_error', handleConnectError);
    socket.on('disconnect', handleDisconnect);

    socket.connect();

    return () => {
      stopped = true;
      socket.off('connect', refreshConversationList);
      socket.off('message:new', refreshConversationList);
      socket.off('conversation:created', refreshConversationList);
      socket.off('connect_error', handleConnectError);
      socket.off('disconnect', handleDisconnect);
      socket.disconnect();
    };
  }, [socket, refreshAuth]);
  //real-time chat end

  const refresh = useCallback(async (signal: AbortSignal) => {
    try {
      const currentProvider = workspace === 'provider' ? await providerApi.getCurrent() : null;
      if (signal.aborted) return;
      // Filter only after reading every API page: incoming conversations can be
      // behind pages of the same account's customer-side enquiries.
      const items = await supportApi.listAll(signal, true);
      if (signal.aborted) return;
      setOwnProviderId(currentProvider?.provider.id);
      const scoped = items.filter((c) => workspace === 'provider'
        ? c.providerId === currentProvider?.provider.id && c.customerId !== userId
        : c.customerId === userId);
      const providerIds = workspace === 'customer' ? [...new Set(scoped.map((c) => c.providerId))] : [];
      const requestIds = [...new Set(scoped.flatMap((c) => c.serviceRequestId ? [c.serviceRequestId] : []))];
      const [providers, requests] = await Promise.all([
        Promise.allSettled(providerIds.map((id) => bookingsApi.provider(id, signal))),
        Promise.allSettled(requestIds.map((id) => bookingsApi.request(id, signal))),
      ]);
      if (signal.aborted) return;
      const providerNames = new Map(providerIds.flatMap((id, index) => providers[index].status === 'fulfilled' ? [[id, providers[index].value.provider.businessName] as const] : []));
      const requestSummaries = new Map(requestIds.flatMap((id, index) => requests[index].status === 'fulfilled' ? [[id, requests[index].value.serviceRequest.rawQuery] as const] : []));
      setConversations(items.map((conversation) => ({ ...conversation, providerName: providerNames.get(conversation.providerId), requestSummary: conversation.serviceRequestId ? requestSummaries.get(conversation.serviceRequestId) : undefined })));
      setLoaded(true); setError(null);
    } catch (caught) { if (!signal.aborted) setError({ error: caught }); }
  }, [workspace]);
  // useVisibleRefresh(refresh, revision, 180000);
  useRefresh(refresh, revision);

  const refreshUnread = useCallback(async (signal: AbortSignal) => {
    try {
      const notifications = await supportApi.unreadMessageNotifications(signal, true);
      if (signal.aborted) return;
      setUnreadNotifications(notifications);
    } catch { /* Unread hints must not interfere with the conversation workspace. */ }
  }, []);
  useRefresh(refreshUnread, revision);

  const scoped = useMemo(() => conversations.filter((c) => workspace === 'provider'
    ? c.providerId === ownProviderId && c.customerId !== userId : c.customerId === userId),
  [conversations, workspace, ownProviderId, userId]);
  const scopedConversationIds = useMemo(() => new Set(scoped.map((conversation) => conversation.id.toLowerCase())), [scoped]);
  const scopedUnreadNotifications = useMemo(() => unreadNotifications.filter((notification) => {
    const id = notification.metadata?.conversationId;
    return typeof id === 'string' && scopedConversationIds.has(id.toLowerCase());
  }), [unreadNotifications, scopedConversationIds]);

  useEffect(() => {
    setHasUnreadConversations?.(scopedUnreadNotifications.length > 0);
  }, [scopedUnreadNotifications.length, setHasUnreadConversations]);

  useEffect(() => {
    if (!conversationId) {
      attemptedConversation.current = undefined;
      attemptedRead.current.clear();
      return;
    }
    const canonicalId = conversationId.toLowerCase();
    if (attemptedConversation.current !== canonicalId) {
      attemptedConversation.current = canonicalId;
      attemptedRead.current.clear();
    }
    const matching = scopedUnreadNotifications.filter((notification) =>
      notification.metadata?.conversationId?.toLowerCase() === canonicalId
      && !attemptedRead.current.has(notification.id));
    if (!matching.length) return;
    matching.forEach((notification) => attemptedRead.current.add(notification.id));
    void Promise.allSettled(matching.map((notification) => supportApi.markNotificationRead(notification.id)))
      .then((results) => {
        const readIds = new Set(results.flatMap((result, index) => result.status === 'fulfilled' ? [matching[index].id] : []));
        if (!readIds.size) return;
        setUnreadNotifications((current) => current.filter((notification) => !readIds.has(notification.id)));
      });
  }, [conversationId, scopedUnreadNotifications]);

  const view = workspace;
  const visible = scoped.slice(0, pages * 20);
  const hasMore = scoped.length > visible.length;
  const unreadConversationIds = useMemo(() => new Set(scopedUnreadNotifications.flatMap((notification) =>
    notification.metadata?.conversationId ? [notification.metadata.conversationId.toLowerCase()] : [])), [scopedUnreadNotifications]);
  useEffect(() => setPages(1), [view]);
  return <main className={`messages-page ${conversationId || isNew ? 'messages-page--detail' : ''}`}>
    <aside className="messages-sidebar" aria-label={t('messages.list.ariaLabel')}><h1>{t('messages.list.title')}</h1>
      <p>{view === 'provider' ? t('messages.list.providerIntro') : t('messages.list.customerIntro')}</p>
      {!loaded && !error && <p role="status">{t('messages.list.loading')}</p>}
      {error && <div role="alert"><p>{userMessageText(error)}</p><button onClick={() => setRevision((n) => n + 1)}>{t('messages.list.retry')}</button></div>}
      {loaded && !error && !scoped.length && <p>{view === 'provider' ? t('messages.list.providerEmpty') : t('messages.list.customerEmpty')}</p>}
      <nav>{visible.map((c) => <Link key={c.id} className={`conversation-link ${c.id === conversationId ? 'selected' : ''}`} to={`/${workspace}/messages/${c.id}`} aria-current={c.id === conversationId ? 'page' : undefined}>
        <span className="conversation-link-heading"><strong>{partner(c, userId)}</strong>{unreadConversationIds.has(c.id.toLowerCase()) && <span className="message-unread-dot" aria-hidden="true" />}</span>
        <span title={c.requestSummary}>{c.requestSummary || (c.serviceRequestId ? t('messages.list.requestConversation') : c.bookingId ? t('messages.list.bookingConversation') : t('messages.list.generalEnquiry'))}</span>
        <small title={c.id}>{t('messages.list.reference', { ref: c.id.slice(0, 8) })}</small>
        <time dateTime={c.updatedAt}>{t('messages.list.updated', { time: time(c.updatedAt) })}</time>
      </Link>)}</nav>
      {hasMore && <button onClick={() => setPages((n) => n + 1)}>{t('messages.list.loadMore')}</button>}
    </aside>
    {/* {conversationId || isNew ? <ConversationPanel key={`${userId}:${conversationId || `${providerId}:${requestId}`}`}
      workspace={workspace} userId={userId} canStart={canStart} conversationId={conversationId} providerId={providerId} requestId={requestId}
      onSent={() => setRevision((n) => n + 1)} /> : <section className="messages-empty"><h2>Select a conversation</h2><p>Your messages and replies are saved here.</p></section>} */}
    {conversationId || isNew ? (
      <ConversationPanel
        key={`${userId}:${conversationId || `${providerId}:${requestId}`}`}
        socket={socket}
        workspace={workspace}
        userId={userId}
        canStart={canStart}
        conversationId={conversationId}
        providerId={providerId}
        requestId={requestId}
        onSent={() => setRevision((n) => n + 1)}
      />
    ) : (
      <section className="messages-empty">
        <h2>{t('messages.empty.title')}</h2>
        <p>{t('messages.empty.body')}</p>
      </section>
    )}
  </main>;
}

function ConversationPanel({ socket, workspace, userId, canStart, conversationId, providerId, requestId, onSent }: {
  socket: Socket; workspace: 'customer' | 'provider'; userId: string; canStart: boolean; conversationId?: string; providerId?: string; requestId?: string; onSent: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [conversation, setConversation] = useState<ConversationView | null>(null);
  const { user } = useAuth();
  const [otherWorkspace, setOtherWorkspace] = useState<'customer' | 'provider' | null>(null);
  const [requestSummary, setRequestSummary] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const messagesRef = useRef<Message[]>([]);
  const createdId = useRef(conversationId);
  const alive = useRef(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<UserMessage | null>(null);
  const [sendError, setSendError] = useState<UserMessage | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const historyLock = useRef(false);
  const historyController = useRef<AbortController | null>(null);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [revision, setRevision] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const prepend = useRef<{ height: number; top: number } | null>(null);
  const initialized = useRef(false);
  const oldestPage = useRef(1);
  const lastPage = useRef<number | undefined>(undefined);
  useEffect(() => { alive.current = true; return () => { alive.current = false; historyController.current?.abort(); }; }, []);
  const merge = useCallback((incoming: Message[]) => {
    messagesRef.current = mergeMessages(messagesRef.current, incoming);
    setMessages(messagesRef.current);
  }, []);

  useEffect(() => {
    if (!conversationId) return;

    const subscribe = () => {
      socket.emit('conversation:subscribe', { conversationId });
    };

    const handleMessage = (event: {
      conversationId: string;
      message: Message;
    }) => {
      if (event.conversationId.toLowerCase() !== conversationId.toLowerCase()) {
        return;
      }

      nearBottom.current = true;
      merge([event.message]);
    };

    const recoverAfterReconnect = () => {
      subscribe();
      setRevision((value) => value + 1);
    };

    socket.on('message:new', handleMessage);
    socket.on('connect', recoverAfterReconnect);

    if (socket.connected) subscribe();

    return () => {
      socket.off('message:new', handleMessage);
      socket.off('connect', recoverAfterReconnect);
      socket.emit('conversation:unsubscribe', { conversationId });
    };
  }, [socket, conversationId, merge]);

  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el) return;
    if (prepend.current) { el.scrollTop = prepend.current.top + el.scrollHeight - prepend.current.height; prepend.current = null; }
    else if (nearBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const refresh = useCallback(async (signal: AbortSignal) => {
    try {
      if (!conversationId) {
        if (!canStart || !providerId) throw new TranslatableError('messages.conversation.chooseProvider');
        if (!initialized.current) {
          initialized.current = true;
          const available = await supportApi.listAll(signal, true);
          if (signal.aborted) return;
          const reusable = available.find((item) => item.customerId === userId && item.providerId === providerId && item.serviceRequestId === (requestId ?? null) && item.bookingId == null);
          const { conversation: opened } = reusable ? { conversation: reusable } : await supportApi.createConversation(providerId, requestId, signal);
          // if (!signal.aborted) navigate(`/customer/messages/${opened.id}`, { replace: true });
          if (!signal.aborted) {
            onSent();
            navigate(`/customer/messages/${opened.id}`, { replace: true });
          }
          return;
        }
      } else if (!initialized.current) {
        const info = await supportApi.get(conversationId, signal);
        if (signal.aborted) return;
        const details: ConversationView = info.conversation;
        const isCustomer = details.customerId === userId;
        if ((workspace === 'customer' && !isCustomer) || (workspace === 'provider' && isCustomer)) {
          setOtherWorkspace(isCustomer ? 'customer' : 'provider'); return;
        }
        if (workspace === 'provider') {
          const current = await providerApi.getCurrent();
          if (signal.aborted) return;
          if (current.provider.id !== details.providerId) throw new TranslatableError('messages.conversation.notInProviderWorkspace');
        }
        if (details.customerId === userId) {
          const provider = await providerApi.getPublic(details.providerId);
          if (signal.aborted) return;
          details.providerName = provider.provider.businessName;
        }
        if (details.serviceRequestId) {
          try {
            const linked = await serviceRequestsApi.get(details.serviceRequestId);
            if (signal.aborted) return;
            details.requestSummary = linked.serviceRequest.rawQuery;
            details.canViewRequest = true;
          } catch { /* Request access is independent of private conversation access. */ }
        }
        if (signal.aborted) return;
        setConversation(details); initialized.current = true;
      }
      const id = createdId.current;
      if (id) {
        const result = await supportApi.messages(id, lastPage.current ? { fromPage: lastPage.current } : {}, signal);
        if (signal.aborted) return;
        if (!lastPage.current) { oldestPage.current = result.oldestPage; setHasEarlier(result.oldestPage > 1); }
        lastPage.current = result.lastPage;
        merge(result.messages);
      }
      if (!signal.aborted) { setReady(true); setError(null); }
    } catch (caught) {
      if (!signal.aborted) {
        if (!conversationId) initialized.current = false;
        setError({ error: caught });
      }
    }
  }, [conversationId, providerId, requestId, canStart, userId, workspace, merge, navigate]);
  // useVisibleRefresh(refresh, revision, conversationId ? 60000 : 0);
  useRefresh(refresh, revision);

  const earlier = async () => {
    if (historyLock.current || !createdId.current || !messagesRef.current.length) return;
    historyLock.current = true; setHistoryBusy(true);
    const controller = new AbortController(); historyController.current = controller;
    try {
      const result = await supportApi.messages(createdId.current, { beforePage: oldestPage.current - 1 }, controller.signal);
      if (!alive.current || controller.signal.aborted) return;
      if (scroll.current) prepend.current = { height: scroll.current.scrollHeight, top: scroll.current.scrollTop };
      merge(result.messages); oldestPage.current = result.oldestPage; setHasEarlier(result.oldestPage > 1); setError(null);
    } catch (caught) { if (alive.current && !controller.signal.aborted) setError({ error: caught }); }
    finally { historyLock.current = false; if (alive.current) setHistoryBusy(false); }
  };
  const send = async (event: FormEvent) => {
    event.preventDefault();
    const body = draft.trim();
    if (!conversationId || !ready || sending.current || !body || body.length > 5000) return;
    sending.current = true; setBusy(true); setSendError(null);
    try {
      const result = await supportApi.sendMessage(conversationId, body);
      if (!alive.current) return;
      nearBottom.current = true; merge([result.message]); setDraft(''); onSent();
    } catch (caught) {
      if (alive.current) {
        const uncertain = caught instanceof ApiError && (caught.status === null || (caught.status ?? 0) >= 500);
        setSendError(uncertain ? { key: 'messages.conversation.uncertainDelivery' } : { error: caught });
        setRevision((n) => n + 1);
      }
    } finally { sending.current = false; if (alive.current) setBusy(false); }
  };
  const linkedRequest = conversation?.serviceRequestId || requestId;
  const canView = conversation ? conversation.canViewRequest : Boolean(requestSummary);
  const customerSide = !conversation || conversation.customerId === userId;
  if (otherWorkspace) return <section className="conversation-panel"><div className="message-notice" role="status">
    <h2>{otherWorkspace === 'customer' ? t('messages.conversation.belongsToCustomer') : t('messages.conversation.belongsToProvider')}</h2>
    <p>{t('messages.conversation.switchHint')}</p>
    {user?.roles.includes(otherWorkspace) && <Link to={`/${otherWorkspace}/messages/${conversationId}`}>{otherWorkspace === 'customer' ? t('messages.conversation.switchToCustomer') : t('messages.conversation.switchToProvider')}</Link>}
    <p><Link to={`/${workspace}/messages`}>{t('messages.conversation.backToMessages')}</Link></p>
  </div></section>;
  return <section className="conversation-panel" aria-label={t('messages.conversation.ariaLabel')}>
    <header><Link className="messages-back" to={`/${workspace}/messages`}>{customerSide ? t('messages.conversation.myEnquiries') : t('messages.conversation.customerMessages')}</Link><h2>{conversation ? partner(conversation, userId) : t('messages.conversation.opening')}</h2>
      <small>{linkedRequest ? t('messages.conversation.requestConversation') : t('messages.conversation.generalEnquiry')}</small>
      {linkedRequest && canView && <div className="message-request"><strong>{conversation?.requestSummary || requestSummary}</strong><Link to={`/${customerSide ? 'customer' : 'provider'}/requests/${linkedRequest}`}>{t('messages.conversation.viewRequest')}</Link></div>}
    </header>
    {error && <div className="message-notice" role="alert"><p>{userMessageText(error)}</p><button onClick={() => setRevision((n) => n + 1)}>{t('messages.conversation.retry')}</button></div>}
    <div className="message-history" ref={scroll} onScroll={() => { const el = scroll.current; if (el) nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
      {!ready && !error && <p role="status">{t('messages.conversation.loading')}</p>}
      {hasEarlier && <button disabled={historyBusy} onClick={() => void earlier()}>{historyBusy ? t('messages.conversation.loadingEarlier') : t('messages.conversation.loadEarlier')}</button>}
      {ready && !messages.length && <p>{t('messages.conversation.noMessages')}</p>}
      <ol>{messages.map((m) => <li className={m.senderId === userId ? 'message-own' : 'message-other'} key={m.id}><span>{m.senderId === userId ? t('messages.conversation.you') : conversation ? partner(conversation, userId) : t('messages.partner.provider')}</span><p>{m.body}</p><time dateTime={m.sentAt}>{time(m.sentAt)}</time></li>)}</ol>
    </div>
    <form className="message-compose" onSubmit={send}>
      {sendError && <p role="alert">{userMessageText(sendError)}</p>}
      <label htmlFor="message-body">{t('messages.conversation.yourMessage')}</label><textarea id="message-body" rows={3} maxLength={5000} value={draft} onChange={(event) => setDraft(event.target.value)} disabled={busy || !ready || !conversationId} />
      <div><small>{t('messages.conversation.characterCount', { length: draft.length })}</small>
        {/* <button type="button" onClick={() => setRevision((n) => n + 1)}>Refresh messages</button> */}
        <button type="submit" disabled={!conversationId || !ready || busy || !draft.trim()}>{busy ? t('messages.conversation.sending') : t('messages.conversation.send')}</button></div>
    </form>
  </section>;
}
