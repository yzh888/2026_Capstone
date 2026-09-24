const { createConversationIndex } = require('./conversationIndex');
const { runDiscoveryPass } = require('./conversationDiscovery');
const { runRecoveryPass } = require('./conversationRecovery');
const { canonicalId, validateConversation, validateMessage } = require('./dto');
const { createMessageStore } = require('./messageStore');
const { createReadScheduler } = require('./readScheduler');
const { createSyncLoop } = require('./syncLoop');
const { decodeTokenExpiry, isTokenExpired } = require('./token');

const SOCKET_AUTH_ERROR = 'INVALID_ACCESS_TOKEN';

const DEFAULT_OPTIONS = {
  pageLimit: 100,
  maxPagesPerPass: 20,
  batchDelayMs: 1000,
  checkIntervalMs: 90 * 1000,
  discoveryIntervalMs: 180 * 1000,
  ackTimeoutMs: 5000,
  retryDelaysMs: [2000, 5000, 15000, 30000],
  maxReadsPerWindow: 40,
  windowMs: 15 * 60 * 1000,
  retryAfterDefaultMs: 60 * 1000,
  maxRateLimitRetries: 3,
  tokenExpirySkewMs: 5000,
};

function requireFunction(value, name) {
  if (typeof value !== 'function') {
    throw new TypeError(`createChatClient: ${name} must be a function.`);
  }
  return value;
}

function retryAfterMs(error, fallback) {
  const value = Number(error && error.retryAfterMs);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function createChatClient(config = {}) {
  if (typeof config.socketUrl !== 'string' || config.socketUrl === '') {
    throw new TypeError('createChatClient: socketUrl must be a non-empty string.');
  }
  const createSocket = requireFunction(config.createSocket, 'createSocket');
  const getAccessToken = requireFunction(config.getAccessToken, 'getAccessToken');
  const refreshSession = requireFunction(config.refreshSession, 'refreshSession');
  if (!config.http || typeof config.http.get !== 'function') {
    throw new TypeError('createChatClient: http.get must be a function.');
  }
  const httpGet = config.http.get;
  const options = { ...DEFAULT_OPTIONS, ...(config.options || {}) };
  if (!Array.isArray(options.retryDelaysMs) || options.retryDelaysMs.length === 0) {
    throw new TypeError('createChatClient: options.retryDelaysMs must be a non-empty array.');
  }
  if (!Number.isInteger(options.pageLimit) || options.pageLimit < 1 || options.pageLimit > 100) {
    throw new TypeError('createChatClient: options.pageLimit must be an integer from 1 to 100.');
  }
  if (!Number.isInteger(options.maxPagesPerPass) || options.maxPagesPerPass < 1) {
    throw new TypeError('createChatClient: options.maxPagesPerPass must be a positive integer.');
  }

  const callbacks = {
    onConnectionState: config.onConnectionState,
    onConversations: config.onConversations,
    onMessages: config.onMessages,
    onActivity: config.onActivity,
    onError: config.onError,
  };

  const store = createMessageStore();
  const index = createConversationIndex();
  const scheduler = createReadScheduler({
    maxReadsPerWindow: options.maxReadsPerWindow,
    windowMs: options.windowMs,
    retryAfterDefaultMs: options.retryAfterDefaultMs,
    maxRateLimitRetries: options.maxRateLimitRetries,
  });

  let generationCounter = 0;
  let runCounter = 0;
  let session = null;
  let connection = { status: 'disconnected', reason: 'not_started' };
  let selectedConversationId = null;
  let emittingLocked = false;

  function invoke(name, payload) {
    const callback = callbacks[name];
    if (typeof callback !== 'function') return;
    try {
      callback(payload);
    } catch (error) {
      if (name !== 'onError') {
        reportError('CALLBACK_ERROR', `The ${name} callback threw: ${error && error.message}`);
      }
    }
  }

  function reportError(code, message, extra = {}) {
    invoke('onError', { code, message, ...extra });
  }

  function setConnection(status, reason) {
    if (connection.status === status && connection.reason === reason) return;
    connection = { status, reason };
    invoke('onConnectionState', { ...connection });
  }

  function messagesSync() {
    const selection = session && session.selection;
    const loopState = selection ? selection.loop.getState() : null;
    return {
      status: loopState ? loopState.status : 'idle',
      total: loopState ? loopState.total : null,
      reason: loopState ? loopState.reason : null,
      error: loopState ? loopState.error : null,
      resumeAt: loopState ? loopState.resumeAt : null,
      subscribed: Boolean(selection && selection.subscribed),
    };
  }

  function conversationsSync() {
    const loopState = session ? session.discovery.getState() : null;
    return {
      status: loopState ? loopState.status : 'idle',
      total: loopState ? loopState.total : null,
      reason: loopState ? loopState.reason : null,
      error: loopState ? loopState.error : null,
      resumeAt: loopState ? loopState.resumeAt : null,
    };
  }

  function emitMessages() {
    if (emittingLocked) return;
    invoke('onMessages', {
      conversationId: selectedConversationId,
      messages: store.snapshot(),
      sync: messagesSync(),
    });
  }

  function emitConversations() {
    if (emittingLocked) return;
    invoke('onConversations', {
      conversations: index.snapshot(),
      sync: conversationsSync(),
    });
  }

  function readThroughScheduler(path, signal) {
    return scheduler.run((readSignal) => httpGet(path, { signal: readSignal }), { signal });
  }

  function classifyReadError(error, selection = null) {
    const status = error && error.status;
    if (status === 401) {
      failAuthentication('http_unauthorized');
      return { terminal: true };
    }
    if (status === 429) {
      reportError('RATE_LIMITED', 'The API rate limit was reached; reads are paused.', {
        status,
        retryAfterMs: retryAfterMs(error, options.retryAfterDefaultMs),
      });
      return { status: 'paused', delayMs: retryAfterMs(error, options.retryAfterDefaultMs) };
    }
    if (selection && (status === 403 || status === 404)) {
      reportError('CONVERSATION_UNAVAILABLE', 'The selected conversation cannot be read.', {
        status,
        conversationId: selection.conversationId,
      });
      makeConversationUnavailable(selection, error);
      return { terminal: true };
    }
    reportError(error && error.code ? String(error.code) : 'READ_FAILED', error && error.message
      ? String(error.message)
      : 'A read failed.', { status: Number.isInteger(status) ? status : null });
    return { status: 'error' };
  }

  function isCurrentSession(currentSession) {
    return session === currentSession;
  }

  function isCurrentSelection(currentSession, runId) {
    return isCurrentSession(currentSession) && session.selection !== null
      && session.selection.runId === runId && !session.selection.unavailable;
  }

  function createDiscoveryLoop(currentSession) {
    const cursor = {};
    return createSyncLoop({
      runPass: async () => {
        const result = await runDiscoveryPass({
          index,
          read: readThroughScheduler,
          pageLimit: options.pageLimit,
          maxPagesPerPass: options.maxPagesPerPass,
          cursor,
          signal: currentSession.abort.signal,
        });
        cursor.nextPage = result.nextPage;
        return result;
      },
      classifyError: (error) => classifyReadError(error),
      intervalMs: options.discoveryIntervalMs,
      batchDelayMs: options.batchDelayMs,
      retryDelaysMs: options.retryDelaysMs,
      onChange: emitConversations,
    });
  }

  function createSelection(currentSession, conversationId) {
    runCounter += 1;
    const selection = {
      conversationId,
      runId: runCounter,
      abort: new AbortController(),
      subscribed: false,
      subscribeAttempts: 0,
      subscribeTimer: null,
      ackTimer: null,
      subscribeVersion: 0,
      unavailable: false,
      loop: null,
    };
    const cursor = {};
    selection.loop = createSyncLoop({
      runPass: async () => {
        const result = await runRecoveryPass({
          conversationId,
          store,
          read: readThroughScheduler,
          pageLimit: options.pageLimit,
          maxPagesPerPass: options.maxPagesPerPass,
          cursor,
          signal: selection.abort.signal,
        });
        cursor.nextPage = result.nextPage;
        return result;
      },
      classifyError: (error) => classifyReadError(error, selection),
      intervalMs: options.checkIntervalMs,
      batchDelayMs: options.batchDelayMs,
      retryDelaysMs: options.retryDelaysMs,
      onChange: emitMessages,
    });
    if (!currentSession.active) selection.loop.setActive(false);
    return selection;
  }

  function clearSubscription(selection) {
    clearTimeout(selection.ackTimer);
    clearTimeout(selection.subscribeTimer);
    selection.ackTimer = null;
    selection.subscribeTimer = null;
    selection.subscribeVersion += 1;
  }

  function teardownSelection(selection, { unsubscribe }) {
    selection.loop.stop();
    selection.abort.abort();
    clearSubscription(selection);
    if (unsubscribe && session && session.socket && connection.status === 'connected') {
      try {
        session.socket.emit('conversation:unsubscribe', { conversationId: selection.conversationId });
      } catch (_error) {
      }
    }
  }

  function makeConversationUnavailable(selection, error) {
    if (!session || session.selection !== selection || selection.unavailable) return;
    selection.unavailable = true;
    selection.subscribed = false;
    teardownSelection(selection, { unsubscribe: true });
    store.reset(selection.conversationId);
    selection.loop.markUnavailable(error);
  }

  function teardownSession(currentSession) {
    if (currentSession.selection) {
      teardownSelection(currentSession.selection, { unsubscribe: false });
      currentSession.selection = null;
    }
    currentSession.discovery.stop();
    currentSession.abort.abort();
    if (currentSession.reconnectTimer) {
      clearTimeout(currentSession.reconnectTimer);
      currentSession.reconnectTimer = null;
    }
    const socket = currentSession.socket;
    currentSession.socket = null;
    if (socket) {
      try {
        if (typeof socket.removeAllListeners === 'function') socket.removeAllListeners();
        socket.disconnect();
      } catch (_error) {
      }
    }
  }

  function failAuthentication(reason) {
    const current = session;
    if (!current) return;
    session = null;
    teardownSession(current);
    store.reset(null);
    index.reset();
    selectedConversationId = null;
    setConnection('auth_failed', reason);
    reportError('AUTH_FAILED', 'The session could not be authenticated; sign in again.', { reason });
    emitConversations();
    emitMessages();
  }

  function openSocket(currentSession, reason, { afterRefresh = false } = {}) {
    const token = getAccessToken();
    if (!token) {
      setConnection('disconnected', 'no_token');
      return;
    }
    if (!afterRefresh && isTokenExpired(token, options.tokenExpirySkewMs)) {
      refreshThenConnect(currentSession, 'token_expired');
      return;
    }
    setConnection('connecting', reason);
    if (isCurrentSession(currentSession) && currentSession.socket) currentSession.socket.connect();
  }

  function connectSocket(reason) {
    const current = session;
    if (!current || !current.socket) return;
    if (connection.status === 'connected' || connection.status === 'connecting') return;
    if (current.refreshing) return;
    openSocket(current, reason);
  }

  function scheduleReconnect(currentSession, delayMs, reason, { refreshFirst = false } = {}) {
    if (currentSession.reconnectTimer) return;
    currentSession.reconnectTimer = setTimeout(() => {
      currentSession.reconnectTimer = null;
      if (!isCurrentSession(currentSession)) return;
      if (refreshFirst) {
        refreshThenConnect(currentSession, reason);
      } else {
        connectSocket(reason);
      }
    }, delayMs);
  }

  function refreshThenConnect(currentSession, reason) {
    if (currentSession.refreshing) return;
    currentSession.refreshing = true;
    setConnection('connecting', reason);
    Promise.resolve()
      .then(() => isCurrentSession(currentSession) ? refreshSession() : undefined)
      .then(
        () => {
          if (!isCurrentSession(currentSession)) return;
          currentSession.refreshing = false;
          currentSession.refreshAttempts = 0;
          openSocket(currentSession, reason, { afterRefresh: true });
        },
        (error) => {
          if (!isCurrentSession(currentSession)) return;
          currentSession.refreshing = false;
          if (error && error.status === 401) {
            failAuthentication('refresh_rejected');
            return;
          }
          currentSession.refreshAttempts += 1;
          const delay = options.retryDelaysMs[
            Math.min(currentSession.refreshAttempts, options.retryDelaysMs.length) - 1
          ];
          reportError('REFRESH_FAILED', 'The session refresh failed; retrying.', {
            status: error && Number.isInteger(error.status) ? error.status : null,
            retryInMs: delay,
          });
          setConnection('disconnected', 'refresh_failed');
          scheduleReconnect(currentSession, delay, reason, { refreshFirst: true });
        },
      );
  }

  function handleConnect(currentSession) {
    clearTimeout(currentSession.reconnectTimer);
    currentSession.reconnectTimer = null;
    currentSession.authRejections = 0;
    currentSession.refreshAttempts = 0;
    currentSession.connectRetries = 0;
    currentSession.connectErrorReported = false;
    setConnection('connected', 'connected');
    if (currentSession.selection && !currentSession.selection.unavailable) {
      currentSession.selection.subscribed = false;
      currentSession.selection.subscribeAttempts = 0;
      subscribe(currentSession, currentSession.selection);
    }
    currentSession.discovery.request();
  }

  function handleConnectError(currentSession, error) {
    const message = error && error.message ? String(error.message) : 'connect_error';
    if (message === SOCKET_AUTH_ERROR) {
      currentSession.authRejections += 1;
      if (currentSession.authRejections > 1) {
        failAuthentication('socket_rejected_after_refresh');
        return;
      }
      setConnection('disconnected', 'token_rejected');
      refreshThenConnect(currentSession, 'token_rejected');
      return;
    }
    if (!currentSession.connectErrorReported) {
      currentSession.connectErrorReported = true;
      reportError('SOCKET_CONNECT_ERROR', message);
    }
    if (currentSession.socket && currentSession.socket.active === false) {
      currentSession.connectRetries += 1;
      const delay = options.retryDelaysMs[
        Math.min(currentSession.connectRetries, options.retryDelaysMs.length) - 1
      ];
      setConnection('disconnected', 'connect_error');
      scheduleReconnect(currentSession, delay, 'connect_retry');
      return;
    }
    setConnection('connecting', 'connect_error');
  }

  function handleDisconnect(currentSession, reason) {
    if (currentSession.selection) {
      clearSubscription(currentSession.selection);
      currentSession.selection.subscribed = false;
      emitMessages();
    }
    if (reason === 'io client disconnect') {
      setConnection('disconnected', 'client_disconnect');
      return;
    }
    if (reason === 'io server disconnect') {
      const expiresAt = currentSession.connectionExpiresAt;
      if (expiresAt !== null && expiresAt <= Date.now() + options.tokenExpirySkewMs) {
        setConnection('disconnected', 'token_expired');
        const token = getAccessToken();
        if (token && !isTokenExpired(token, options.tokenExpirySkewMs)) {
          openSocket(currentSession, 'token_expired');
        } else {
          refreshThenConnect(currentSession, 'token_expired');
        }
        return;
      }
      setConnection('disconnected', 'server_disconnect');
      return;
    }
    setConnection('connecting', reason);
  }

  function handleMessageEvent(currentSession, payload) {
    const message = payload && payload.message;
    const problem = validateMessage(message);
    if (problem || typeof payload.conversationId !== 'string') {
      reportError('INVALID_EVENT', `Ignored a message:new event: ${problem || 'conversationId missing'}`);
      return;
    }
    const conversationId = canonicalId(payload.conversationId);
    if (canonicalId(message.conversationId) !== conversationId) {
      reportError('INVALID_EVENT', 'Ignored a message:new event whose ids disagree.');
      return;
    }
    if (currentSession.selection && currentSession.selection.conversationId === conversationId
      && currentSession.selection.unavailable) return;
    ingestLiveMessage(currentSession, conversationId, message);
    invoke('onActivity', {
      kind: 'message',
      conversationId,
      serviceRequestId: serviceRequestIdOf(conversationId),
      message,
    });
  }

  function handleConversationCreatedEvent(currentSession, payload) {
    const conversation = payload && payload.conversation;
    const problem = validateConversation(conversation);
    if (problem) {
      reportError('INVALID_EVENT', `Ignored a conversation:created event: ${problem}`);
      return;
    }
    const outcome = index.upsert(conversation);
    if (outcome === 'added' || outcome === 'updated') emitConversations();
    invoke('onActivity', {
      kind: 'created',
      conversationId: canonicalId(conversation.id),
      serviceRequestId: conversation.serviceRequestId || null,
      message: null,
    });
  }

  function serviceRequestIdOf(conversationId) {
    const conversation = index.get(conversationId);
    return conversation && conversation.serviceRequestId ? conversation.serviceRequestId : null;
  }

  function ingestLiveMessage(currentSession, conversationId, message) {
    if (selectedConversationId === conversationId) {
      if (!currentSession.selection || currentSession.selection.unavailable) return;
      const outcome = store.add(message);
      if (outcome === 'added') emitMessages();
      if (outcome === 'rejected') {
        reportError('INVALID_EVENT', store.getLastRejection() || 'Message rejected.');
      }
    }
    if (index.has(conversationId)) {
      if (index.touch(conversationId, message.sentAt)) emitConversations();
    } else {
      currentSession.discovery.request();
    }
  }

  function registerSocketListeners(currentSession, socket) {
    const guarded = (handler) => (...args) => {
      if (!isCurrentSession(currentSession)) return;
      handler(currentSession, ...args);
    };
    socket.on('connect', guarded(handleConnect));
    socket.on('connect_error', guarded(handleConnectError));
    socket.on('disconnect', guarded(handleDisconnect));
    socket.on('message:new', guarded(handleMessageEvent));
    socket.on('conversation:created', guarded(handleConversationCreatedEvent));
  }

  function subscribe(currentSession, selection) {
    if (!currentSession.socket || connection.status !== 'connected' || selection.unavailable) return;
    clearSubscription(selection);
    const version = selection.subscribeVersion;
    const runId = selection.runId;
    const conversationId = selection.conversationId;
    let settled = false;

    function settleAck() {
      if (settled || !isCurrentSelection(currentSession, runId) || version !== selection.subscribeVersion) return false;
      settled = true;
      clearTimeout(selection.ackTimer);
      selection.ackTimer = null;
      return true;
    }

    selection.ackTimer = setTimeout(() => {
      if (!settleAck()) return;
      reportError('SUBSCRIBE_TIMEOUT', 'No acknowledgement for the subscription in time.', {
        conversationId,
      });
      selection.loop.request();
      retrySubscribe(currentSession, selection);
    }, options.ackTimeoutMs);

    try {
      currentSession.socket.emit('conversation:subscribe', { conversationId }, (reply) => {
        if (!settleAck()) return;
        handleSubscribeReply(currentSession, selection, reply);
      });
    } catch (error) {
      if (!settleAck()) return;
      reportError('SUBSCRIBE_FAILED', error && error.message ? String(error.message) : 'emit failed');
      selection.loop.request();
      retrySubscribe(currentSession, selection);
    }
  }

  function handleSubscribeReply(currentSession, selection, reply) {
    if (reply && reply.ok === true) {
      selection.subscribed = true;
      selection.subscribeAttempts = 0;
      selection.loop.request();
      emitMessages();
      return;
    }
    const code = reply && reply.error && reply.error.code ? String(reply.error.code) : 'UNKNOWN';
    if (code === 'SUBSCRIPTION_SUPERSEDED') return;
    if (code === 'FORBIDDEN' || code === 'CONVERSATION_NOT_FOUND' || code === 'VALIDATION_ERROR') {
      reportError('CONVERSATION_UNAVAILABLE', 'The conversation cannot be subscribed to.', {
        serverCode: code,
        conversationId: selection.conversationId,
      });
      makeConversationUnavailable(selection, { code, message: reply.error.message });
      return;
    }
    reportError('SUBSCRIBE_FAILED', reply && reply.error && reply.error.message
      ? String(reply.error.message)
      : 'The subscription was refused.', { serverCode: code, conversationId: selection.conversationId });
    selection.loop.request();
    retrySubscribe(currentSession, selection);
  }

  function retrySubscribe(currentSession, selection) {
    if (selection.subscribeAttempts >= options.retryDelaysMs.length) return;
    const delay = options.retryDelaysMs[selection.subscribeAttempts];
    selection.subscribeAttempts += 1;
    const runId = selection.runId;
    selection.subscribeTimer = setTimeout(() => {
      selection.subscribeTimer = null;
      if (!isCurrentSelection(currentSession, runId) || selection.subscribed) return;
      subscribe(currentSession, selection);
    }, delay);
  }

  function start({ userId, generation } = {}) {
    if (session) stop();
    generationCounter += 1;
    const currentSession = {
      generation: generation === undefined || generation === null ? generationCounter : generation,
      userId: userId === undefined ? null : userId,
      abort: new AbortController(),
      socket: null,
      connectionExpiresAt: null,
      selection: null,
      discovery: null,
      authRejections: 0,
      refreshAttempts: 0,
      connectRetries: 0,
      refreshing: false,
      connectErrorReported: false,
      reconnectTimer: null,
      active: true,
    };
    session = currentSession;
    currentSession.discovery = createDiscoveryLoop(currentSession);

    const socket = createSocket(config.socketUrl, {
      autoConnect: false,
      forceNew: true,
      reconnection: true,
      auth: (callback) => {
        const token = isCurrentSession(currentSession) ? getAccessToken() : null;
        // The host may rotate its token while this connection still uses the old one.
        currentSession.connectionExpiresAt = decodeTokenExpiry(token);
        callback({ token });
      },
    });
    if (!socket || typeof socket.on !== 'function' || typeof socket.emit !== 'function') {
      session = null;
      throw new TypeError('createChatClient: createSocket must return a Socket.IO client socket.');
    }
    currentSession.socket = socket;
    registerSocketListeners(currentSession, socket);

    setConnection('disconnected', 'starting');
    if (selectedConversationId !== null) {
      store.reset(selectedConversationId);
      currentSession.selection = createSelection(currentSession, selectedConversationId);
      if (!index.has(selectedConversationId)) currentSession.discovery.request();
      currentSession.selection.loop.request();
    }
    currentSession.discovery.request();
    connectSocket('start');
  }

  function stop() {
    const current = session;
    session = null;
    emittingLocked = true;
    if (current) teardownSession(current);
    emittingLocked = false;
    store.reset(null);
    index.reset();
    selectedConversationId = null;
    setConnection('disconnected', 'stopped');
    emitConversations();
    emitMessages();
  }

  function selectConversation(conversationId) {
    const next = conversationId === null || conversationId === undefined
      ? null
      : canonicalId(conversationId);
    if (next === selectedConversationId) return;
    const current = session;
    if (current && current.selection) {
      teardownSelection(current.selection, { unsubscribe: true });
      current.selection = null;
    }
    selectedConversationId = next;
    store.reset(next);
    if (!current) {
      emitMessages();
      return;
    }
    if (next === null) {
      emitMessages();
      return;
    }
    current.selection = createSelection(current, next);
    emitMessages();
    if (!index.has(next)) current.discovery.request();
    if (connection.status === 'connected') {
      subscribe(current, current.selection);
    } else {
      current.selection.loop.request();
    }
  }

  function messageSent(conversationId, message) {
    const current = session;
    if (!current) return;
    const problem = validateMessage(message);
    if (problem) {
      reportError('INVALID_MESSAGE', problem);
      return;
    }
    const id = canonicalId(conversationId);
    if (canonicalId(message.conversationId) !== id) {
      reportError('INVALID_MESSAGE', 'The message belongs to another conversation.');
      return;
    }
    ingestLiveMessage(current, id, message);
  }

  function setActive(active) {
    const current = session;
    if (!current) return;
    const next = Boolean(active);
    if (next && connection.status === 'disconnected') connectSocket('activated');
    if (current.active === next) return;
    current.active = next;
    current.discovery.setActive(next);
    if (current.selection) current.selection.loop.setActive(next);
  }

  function refresh() {
    const current = session;
    if (!current) return;
    if (connection.status === 'disconnected') connectSocket('refresh');
    current.discovery.request();
    if (current.selection) current.selection.loop.request();
  }

  function getState() {
    return {
      session: session ? { generation: session.generation, userId: session.userId } : null,
      connection: { ...connection },
      selectedConversationId,
      messages: { ...messagesSync(), count: store.count() },
      conversations: { ...conversationsSync(), count: index.count() },
      reads: scheduler.getState(),
    };
  }

  return {
    getState,
    messageSent,
    refresh,
    selectConversation,
    setActive,
    start,
    stop,
  };
}

module.exports = { DEFAULT_OPTIONS, SOCKET_AUTH_ERROR, createChatClient };
