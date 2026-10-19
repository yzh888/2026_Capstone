const http = require('node:http');
const jwt = require('jsonwebtoken');
const { io: connectSocket } = require('socket.io-client');

// Sets NODE_ENV and the JWT secrets before ../src/app is loaded.
require('./helpers/test-schema');

const { app } = require('../src/app');
const { closePool } = require('../src/config/database');
const { getAuthConfig } = require('../src/config/env');
const { attachRealtime, closeRealtime, getIo } = require('../src/realtime/realtime.server');
const publisher = require('../src/realtime/publisher');
const supportService = require('../src/services/support.service');
const userRepository = require('../src/repositories/user.repository');
const { AppError } = require('../src/utils/app-error');
const { createChatClient } = require('../../chat-client');
const { createFakeApi } = require('./helpers/chat-client-fakes');

jest.setTimeout(30_000);

const WAIT_MS = 5000;
const QUIET_MS = 300;

const users = {
  customer: '11111111-1111-4111-8111-111111111111',
  provider: '22222222-2222-4222-8222-222222222222',
  stranger: '33333333-3333-4333-8333-333333333333',
};

let httpServer;
let port;
let baseUrl;
let maintenance = false;
const clients = [];

function signAccessToken(userId, { expiresIn = '15m', roles = ['customer'] } = {}) {
  return jwt.sign(
    { roles, type: 'access' },
    getAuthConfig().accessSecret,
    {
      algorithm: 'HS256',
      audience: 'workshop-ai-client',
      expiresIn,
      issuer: 'workshop-ai-api',
      subject: userId,
    },
  );
}

function waitUntil(condition, timeoutMs = WAIT_MS, label = 'condition') {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const timer = setInterval(() => {
      if (condition()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - startedAt > timeoutMs) {
        clearInterval(timer);
        reject(new Error(`Timed out waiting for ${label} after ${timeoutMs} ms.`));
      }
    }, 20);
  });
}

function settle(ms = QUIET_MS) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function listen(server, listenPort = 0) {
  await new Promise((resolve) => {
    server.listen(listenPort, '127.0.0.1', resolve);
  });
  return server.address().port;
}

// Authorization without the database: the customer and the provider may
// read every conversation created in the fake API; anyone else may not.
function stubAuthorization() {
  jest.spyOn(supportService, 'authorizeConversation').mockImplementation(async (id, userId) => {
    const known = clients.some((entry) => entry.api.conversations.some((conv) => conv.id === id));
    if (!known) throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation was not found.');
    if (userId !== users.customer && userId !== users.provider) {
      throw new AppError(403, 'FORBIDDEN', 'You are not a participant in this conversation.');
    }
    return { conversation: { id }, isParticipant: true, provider: null };
  });
}

function stubAccountState() {
  jest.spyOn(userRepository, 'findAuthStateById').mockImplementation(async (userId) => {
    if (!Object.values(users).includes(userId)) return null;

    return {
      id: userId,
      accountStatus: 'active',
      authVersion: 0,
      roles: userId === users.provider ? ['customer', 'provider'] : ['customer'],
    };
  });
}

function createClient({ userId, token, options = {}, api = createFakeApi() }) {
  const events = { connection: [], conversations: [], messages: [], activity: [], errors: [] };
  const state = { token };
  const refreshSession = jest.fn(async () => {
    state.token = signAccessToken(userId);
  });
  const client = createChatClient({
    socketUrl: baseUrl,
    createSocket: (url, socketOptions) => connectSocket(url, {
      ...socketOptions,
      transports: ['websocket'],
      reconnectionDelay: 100,
      reconnectionDelayMax: 200,
    }),
    getAccessToken: () => state.token,
    refreshSession,
    http: { get: (path, init) => api.get(path, init) },
    onConnectionState: (event) => events.connection.push(event),
    onConversations: (event) => events.conversations.push(event),
    onMessages: (event) => events.messages.push(event),
    onActivity: (event) => events.activity.push(event),
    onError: (event) => events.errors.push(event),
    options: {
      pageLimit: 5,
      checkIntervalMs: 60_000,
      discoveryIntervalMs: 60_000,
      ackTimeoutMs: 2000,
      retryDelaysMs: [200, 500],
      maxReadsPerWindow: 1000,
      ...options,
    },
  });
  const handle = {
    api,
    client,
    events,
    refreshSession,
    state,
    userId,
    connection: () => events.connection[events.connection.length - 1],
    messages: () => events.messages[events.messages.length - 1],
    conversations: () => events.conversations[events.conversations.length - 1],
    errorCodes: () => events.errors.map((entry) => entry.code),
  };
  clients.push(handle);
  return handle;
}

async function connected(handle) {
  await waitUntil(() => handle.connection() && handle.connection().status === 'connected', WAIT_MS, 'connection');
}

async function subscribed(handle) {
  await waitUntil(
    () => handle.messages() && handle.messages().sync.subscribed && handle.messages().sync.status === 'synced',
    WAIT_MS,
    'subscription',
  );
}

async function startServer(listenPort = 0) {
  httpServer = http.createServer(app);
  attachRealtime(httpServer);
  // Lets a test refuse namespace connections without touching authentication.
  getIo().use((socket, next) => (maintenance ? next(new Error('MAINTENANCE')) : next()));
  port = await listen(httpServer, listenPort);
  baseUrl = `http://127.0.0.1:${port}`;
}

beforeAll(async () => {
  await startServer();
});

beforeEach(() => {
  stubAccountState();
  stubAuthorization();
});

afterEach(() => {
  maintenance = false;
  while (clients.length > 0) {
    clients.pop().client.stop();
  }
  jest.restoreAllMocks();
});

afterAll(async () => {
  await closeRealtime();
  await closePool();
});

test('connects with the handshake token, subscribes with a real acknowledgement and receives published messages', async () => {
  const handle = createClient({ userId: users.customer, token: signAccessToken(users.customer) });
  const conv = handle.api.addConversation({ customerId: users.customer });
  const existing = handle.api.addMessage(conv.id);
  handle.client.start({ userId: users.customer });
  handle.client.selectConversation(conv.id);
  await connected(handle);
  await subscribed(handle);
  expect(handle.messages().messages.map((entry) => entry.id)).toEqual([existing.id]);
  expect(getIo().sockets.adapter.rooms.get(`conversation:${conv.id}`).size).toBe(1);

  const live = handle.api.addMessage(conv.id, { body: 'published after commit' });
  publisher.publishMessageCreated({ conversationId: conv.id, message: live, recipientUserId: users.provider });
  await waitUntil(() => handle.messages().messages.length === 2, WAIT_MS, 'live message');
  expect(handle.messages().messages[1]).toMatchObject({ id: live.id, body: 'published after commit' });
  expect(handle.events.activity).toEqual([
    { kind: 'message', conversationId: conv.id, serviceRequestId: null, message: live },
  ]);
  expect(handle.errorCodes()).toEqual([]);
});

test('a conversation:created event addressed to the user is indexed without a read', async () => {
  const handle = createClient({ userId: users.customer, token: signAccessToken(users.customer) });
  handle.client.start({ userId: users.customer });
  await connected(handle);
  await waitUntil(() => handle.conversations() && handle.conversations().sync.status === 'synced');
  const requestsBefore = handle.api.requests.length;

  const created = handle.api.addConversation({ customerId: users.customer, serviceRequestId: 'sr-1' });
  publisher.publishConversationCreated({ conversation: created, recipientUserId: users.customer });
  await waitUntil(() => handle.conversations().conversations.length === 1, WAIT_MS, 'conversation event');
  expect(handle.events.activity).toEqual([
    { kind: 'created', conversationId: created.id, serviceRequestId: 'sr-1', message: null },
  ]);
  await settle();
  expect(handle.api.requests.length).toBe(requestsBefore);
});

test('both participants receive a message published to the conversation room and the recipient room once', async () => {
  const api = createFakeApi();
  const customer = createClient({ userId: users.customer, token: signAccessToken(users.customer), api });
  const provider = createClient({
    userId: users.provider,
    token: signAccessToken(users.provider, { roles: ['customer', 'provider'] }),
    api,
  });
  const conv = api.addConversation({ customerId: users.customer, providerId: 'provider-profile' });
  customer.client.start({ userId: users.customer });
  provider.client.start({ userId: users.provider });
  customer.client.selectConversation(conv.id);
  provider.client.selectConversation(conv.id);
  await subscribed(customer);
  await subscribed(provider);

  const live = api.addMessage(conv.id, { senderId: users.customer });
  customer.client.messageSent(conv.id, live);
  publisher.publishMessageCreated({ conversationId: conv.id, message: live, recipientUserId: users.provider });
  await waitUntil(() => provider.messages().messages.length === 1, WAIT_MS, 'delivery to provider');
  await settle();
  expect(customer.messages().messages).toHaveLength(1);
  expect(provider.messages().messages).toHaveLength(1);
  expect(provider.events.activity).toHaveLength(1);
});

test('an unauthorized subscription is acknowledged by the server and marks the conversation unavailable', async () => {
  const handle = createClient({ userId: users.stranger, token: signAccessToken(users.stranger) });
  const conv = handle.api.addConversation();
  handle.client.start({ userId: users.stranger });
  await connected(handle);
  handle.client.selectConversation(conv.id);
  await waitUntil(() => handle.messages() && handle.messages().sync.status === 'unavailable', WAIT_MS, 'unavailable');
  expect(handle.messages().sync.error).toMatchObject({ code: 'FORBIDDEN' });
  expect(handle.errorCodes()).toContain('CONVERSATION_UNAVAILABLE');
  expect(handle.api.requests.filter((path) => path.includes('/messages'))).toEqual([]);
});

test('a handshake with an invalid token is refreshed once and then accepted', async () => {
  const handle = createClient({ userId: users.customer, token: 'not-a-token' });
  handle.client.start({ userId: users.customer });
  await connected(handle);
  expect(handle.refreshSession).toHaveBeenCalledTimes(1);
  expect(handle.events.connection.map((entry) => entry.reason)).toEqual(
    expect.arrayContaining(['token_rejected', 'connected']),
  );
});

test('when the server disconnects an expired token the client refreshes, reconnects and resubscribes', async () => {
  const handle = createClient({
    userId: users.customer,
    token: signAccessToken(users.customer, { expiresIn: '3s' }),
    options: { tokenExpirySkewMs: 0 },
  });
  const conv = handle.api.addConversation({ customerId: users.customer });
  handle.client.start({ userId: users.customer });
  handle.client.selectConversation(conv.id);
  await subscribed(handle);

  await waitUntil(() => handle.refreshSession.mock.calls.length === 1, 10_000, 'refresh at expiry');
  await waitUntil(
    () => handle.connection().status === 'connected'
      && handle.events.connection.some((entry) => entry.reason === 'token_expired'),
    WAIT_MS,
    'reconnection',
  );
  await subscribed(handle);

  const live = handle.api.addMessage(conv.id, { body: 'after reconnect' });
  publisher.publishMessageCreated({ conversationId: conv.id, message: live, recipientUserId: users.provider });
  await waitUntil(() => handle.messages().messages.length === 1, WAIT_MS, 'delivery after reconnect');
  expect(handle.messages().messages[0].body).toBe('after reconnect');
});

test('uses an already refreshed host token when the old socket token expires', async () => {
  const handle = createClient({
    userId: users.customer,
    token: signAccessToken(users.customer, { expiresIn: '3s' }),
    options: { tokenExpirySkewMs: 0 },
  });
  const conv = handle.api.addConversation({ customerId: users.customer });
  handle.client.start({ userId: users.customer });
  handle.client.selectConversation(conv.id);
  await subscribed(handle);
  handle.state.token = signAccessToken(users.customer);

  await waitUntil(
    () => handle.connection().status === 'connected'
      && handle.events.connection.some((entry) => entry.reason === 'token_expired'),
    10_000,
    'reconnection using the host token',
  );
  await subscribed(handle);
  expect(handle.refreshSession).not.toHaveBeenCalled();
  const live = handle.api.addMessage(conv.id, { body: 'after host token rotation' });
  publisher.publishMessageCreated({ conversationId: conv.id, message: live, recipientUserId: users.provider });
  await waitUntil(() => handle.messages().messages.some((entry) => entry.id === live.id));
});

test('a server-side disconnect with a valid token is reported and left to the host; refresh() reconnects', async () => {
  const handle = createClient({
    userId: users.customer,
    token: signAccessToken(users.customer),
    options: { checkIntervalMs: 300 },
  });
  const conv = handle.api.addConversation({ customerId: users.customer });
  handle.client.start({ userId: users.customer });
  handle.client.selectConversation(conv.id);
  await subscribed(handle);

  // The server closes the connection the way it does at token expiry, but
  // the token is still valid.
  getIo().sockets.sockets.forEach((socket) => socket.disconnect(true));
  await waitUntil(() => handle.connection().reason === 'server_disconnect', WAIT_MS, 'server disconnect');
  expect(handle.refreshSession).not.toHaveBeenCalled();

  // History still syncs over HTTP while the socket is down.
  const missed = handle.api.addMessage(conv.id, { body: 'missed while the socket was down' });
  await waitUntil(() => handle.messages().messages.some((entry) => entry.id === missed.id), WAIT_MS, 'HTTP check');
  expect(handle.connection()).toEqual({ status: 'disconnected', reason: 'server_disconnect' });
  expect(handle.messages().sync.subscribed).toBe(false);

  handle.client.refresh();
  await connected(handle);
  await subscribed(handle);
  const live = handle.api.addMessage(conv.id, { body: 'after the host asked for a refresh' });
  publisher.publishMessageCreated({ conversationId: conv.id, message: live, recipientUserId: users.provider });
  await waitUntil(() => handle.messages().messages.some((entry) => entry.id === live.id), WAIT_MS, 'delivery after refresh');
});

test('a lost transport reconnects by itself once the server is back, resubscribes and recovers what was missed', async () => {
  const handle = createClient({ userId: users.customer, token: signAccessToken(users.customer) });
  const conv = handle.api.addConversation({ customerId: users.customer });
  handle.client.start({ userId: users.customer });
  handle.client.selectConversation(conv.id);
  await subscribed(handle);

  // Closing the realtime server also closes the HTTP server it is attached
  // to; clients see the transport close and keep trying to reconnect.
  await closeRealtime();
  await waitUntil(() => handle.connection().status === 'connecting', WAIT_MS, 'reconnecting');
  const missed = handle.api.addMessage(conv.id, { body: 'sent while the server was down' });

  await startServer(port);
  await connected(handle);
  await waitUntil(
    () => handle.messages().sync.subscribed && handle.messages().messages.some((entry) => entry.id === missed.id),
    WAIT_MS,
    'recovery after reconnect',
  );
  expect(handle.messages().sync).toMatchObject({ status: 'synced', total: 1, subscribed: true });
  expect(handle.refreshSession).not.toHaveBeenCalled();
});

test('a connection refused by a server middleware is retried by the client until the server accepts it', async () => {
  const handle = createClient({
    userId: users.customer,
    token: signAccessToken(users.customer),
    options: { checkIntervalMs: 300 },
  });
  const conv = handle.api.addConversation({ customerId: users.customer });
  handle.client.start({ userId: users.customer });
  handle.client.selectConversation(conv.id);
  await subscribed(handle);

  maintenance = true;
  getIo().sockets.sockets.forEach((socket) => socket.conn.close());
  await waitUntil(
    () => handle.events.errors.some((entry) => entry.code === 'SOCKET_CONNECT_ERROR' && entry.message === 'MAINTENANCE'),
    WAIT_MS,
    'refused reconnection',
  );
  const missed = handle.api.addMessage(conv.id, { body: 'while refused' });
  await waitUntil(() => handle.messages().messages.some((entry) => entry.id === missed.id), WAIT_MS, 'HTTP check');
  expect(handle.connection().status).not.toBe('connected');
  expect(handle.refreshSession).not.toHaveBeenCalled();

  maintenance = false;
  await connected(handle);
  await subscribed(handle);
  const live = handle.api.addMessage(conv.id, { body: 'accepted again' });
  publisher.publishMessageCreated({ conversationId: conv.id, message: live, recipientUserId: users.provider });
  await waitUntil(() => handle.messages().messages.some((entry) => entry.id === live.id), WAIT_MS, 'delivery after acceptance');
  expect(handle.events.errors.filter((entry) => entry.code === 'SOCKET_CONNECT_ERROR')).toHaveLength(1);
});
