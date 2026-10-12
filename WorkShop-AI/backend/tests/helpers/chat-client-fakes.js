const BASE_TIME = Date.parse('2026-09-24T00:00:00.000Z');

function base64Url(value) {
  return Buffer.from(value).toString('base64url');
}

function makeToken(expiresInSeconds, now = Date.now()) {
  const exp = Math.floor(now / 1000) + expiresInSeconds;
  return `${base64Url('{"alg":"HS256"}')}.${base64Url(JSON.stringify({ sub: 'user', exp }))}.sig`;
}

// Ids must look like UUIDs: the realtime server validates conversation ids
// before authorizing a subscription.
function uuidLike(prefix, sequence) {
  const block = prefix.repeat(4);
  return `${block}${block}-${block}-4${prefix.repeat(3)}-8${prefix.repeat(3)}-${sequence.toString(16).padStart(12, '0')}`;
}

function apiError(status, code, extra = {}) {
  const error = new Error(`${status} ${code}`);
  error.status = status;
  error.code = code;
  Object.assign(error, extra);
  return error;
}

// The backend orders messages by (sent_at, id) and conversations by the
// requested sort. An empty page beyond the end reports total 0, exactly like
// `COUNT(*) OVER()` with `rows[0]?.total_count || 0`.
function createFakeApi() {
  const conversations = [];
  const messages = new Map();
  const requests = [];
  let sequence = 0;
  let clock = BASE_TIME;
  let failure = null;
  let beforeRead = null;
  let deferReads = false;
  const deferred = [];

  function nextTime(offsetMs = 1000) {
    clock += offsetMs;
    return new Date(clock).toISOString();
  }

  function addConversation(fields = {}) {
    sequence += 1;
    const createdAt = fields.createdAt || nextTime();
    const conversation = {
      id: fields.id || uuidLike('c', sequence),
      customerId: fields.customerId || 'customer-1',
      providerId: fields.providerId || 'provider-1',
      serviceRequestId: fields.serviceRequestId || null,
      bookingId: fields.bookingId || null,
      createdAt,
      updatedAt: fields.updatedAt || createdAt,
    };
    conversations.push(conversation);
    messages.set(conversation.id, []);
    return conversation;
  }

  function addMessage(conversationId, fields = {}) {
    sequence += 1;
    const sentAt = fields.sentAt || nextTime();
    const message = {
      id: fields.id || uuidLike('a', sequence),
      conversationId,
      senderId: fields.senderId || 'customer-1',
      body: fields.body || `message ${sequence}`,
      sentAt,
      readAt: null,
    };
    if (!messages.has(conversationId)) messages.set(conversationId, []);
    messages.get(conversationId).push(message);
    const conversation = conversations.find((entry) => entry.id === conversationId);
    if (conversation && Date.parse(sentAt) > Date.parse(conversation.updatedAt)) {
      conversation.updatedAt = sentAt;
    }
    return message;
  }

  function sortedMessages(conversationId) {
    return [...(messages.get(conversationId) || [])].sort((left, right) => {
      const byTime = Date.parse(left.sentAt) - Date.parse(right.sentAt);
      if (byTime !== 0) return byTime;
      return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
    });
  }

  function sortedConversations(sort) {
    const copy = [...conversations];
    if (sort === 'created') {
      copy.sort((left, right) => {
        const byTime = Date.parse(left.createdAt) - Date.parse(right.createdAt);
        if (byTime !== 0) return byTime;
        return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
      });
    } else {
      copy.sort((left, right) => {
        const byTime = Date.parse(right.updatedAt) - Date.parse(left.updatedAt);
        if (byTime !== 0) return byTime;
        return left.id < right.id ? 1 : left.id > right.id ? -1 : 0;
      });
    }
    return copy;
  }

  function page(items, pageNumber, limit) {
    const slice = items.slice((pageNumber - 1) * limit, pageNumber * limit);
    const total = slice.length > 0 ? items.length : 0;
    return {
      items: slice.map((item) => ({ ...item })),
      pagination: {
        page: pageNumber,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  function respond(path) {
    const url = new URL(path, 'http://fake.local');
    const pageNumber = Number(url.searchParams.get('page') || '1');
    const limit = Number(url.searchParams.get('limit') || '20');
    const messagesMatch = url.pathname.match(/^\/conversations\/([^/]+)\/messages$/);
    if (messagesMatch) {
      const conversationId = decodeURIComponent(messagesMatch[1]);
      if (!messages.has(conversationId)) throw apiError(404, 'CONVERSATION_NOT_FOUND');
      const result = page(sortedMessages(conversationId), pageNumber, limit);
      return { messages: result.items, pagination: result.pagination };
    }
    if (url.pathname === '/conversations') {
      const sort = url.searchParams.get('sort') || 'recent';
      const result = page(sortedConversations(sort), pageNumber, limit);
      return { conversations: result.items, pagination: result.pagination };
    }
    throw apiError(404, 'NOT_FOUND');
  }

  function get(path, { signal } = {}) {
    requests.push(path);
    if (beforeRead) beforeRead(path, requests.length);
    if (failure) {
      const error = typeof failure === 'function' ? failure(path) : failure;
      failure = null;
      if (error) return Promise.reject(error);
    }
    if (deferReads) {
      return new Promise((resolve, reject) => {
        const entry = { path, resolve: () => resolve(respond(path)), reject };
        if (signal) {
          signal.addEventListener('abort', () => {
            const abortError = new Error('aborted');
            abortError.name = 'AbortError';
            reject(abortError);
          });
        }
        deferred.push(entry);
      });
    }
    return Promise.resolve(respond(path));
  }

  return {
    addConversation,
    addMessage,
    conversations,
    failNextWith(error) {
      failure = error;
    },
    get,
    messagesOf: sortedMessages,
    nextTime,
    releaseDeferred() {
      const pending = deferred.splice(0);
      pending.forEach((entry) => entry.resolve());
      return pending.length;
    },
    requests,
    setBeforeRead(hook) {
      beforeRead = hook;
    },
    setDeferReads(value) {
      deferReads = value;
    },
    deferred,
  };
}

// Mimics the parts of a socket.io-client Socket the chat client uses. The
// test plays the server: `serverConnect()`, `serverEvent()`, and so on.
function createFakeSocket(url, options) {
  const listeners = new Map();
  const socket = {
    url,
    options,
    connected: false,
    connectCalls: 0,
    disconnectCalls: 0,
    emitted: [],
    on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(handler);
      return socket;
    },
    off(event, handler) {
      const list = listeners.get(event) || [];
      listeners.set(event, list.filter((entry) => entry !== handler));
      return socket;
    },
    removeAllListeners() {
      listeners.clear();
      return socket;
    },
    connect() {
      socket.connectCalls += 1;
      options.auth((auth) => { socket.handshakeToken = auth.token; });
      return socket;
    },
    disconnect() {
      socket.disconnectCalls += 1;
      if (socket.connected) {
        socket.connected = false;
        socket.fire('disconnect', 'io client disconnect');
      }
      return socket;
    },
    emit(event, payload, ack) {
      socket.emitted.push({ event, payload, ack });
      return socket;
    },
    fire(event, ...args) {
      (listeners.get(event) || []).slice().forEach((handler) => handler(...args));
    },
    listenerCount(event) {
      return (listeners.get(event) || []).length;
    },
    // --- test controls -----------------------------------------------------
    serverConnect() {
      socket.connected = true;
      socket.fire('connect');
    },
    serverConnectError(message) {
      socket.fire('connect_error', new Error(message));
    },
    serverDisconnect(reason) {
      socket.connected = false;
      socket.fire('disconnect', reason);
    },
    serverEvent(event, payload) {
      socket.fire(event, payload);
    },
    emittedOf(event) {
      return socket.emitted.filter((entry) => entry.event === event);
    },
    lastEmitted(event) {
      const list = socket.emittedOf(event);
      return list[list.length - 1] || null;
    },
    // Resolves the current auth payload the way socket.io-client would.
    resolveAuth() {
      return new Promise((resolve) => options.auth(resolve));
    },
  };
  return socket;
}

module.exports = { BASE_TIME, apiError, createFakeApi, createFakeSocket, makeToken, uuidLike };
