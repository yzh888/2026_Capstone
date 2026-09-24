const http = require('node:http');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { io: connectSocket } = require('socket.io-client');

const { dropTestSchema, installTestSchema } = require('./helpers/test-schema');

const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool } = require('../src/config/database');
const { getAuthConfig, getDatabaseConfig } = require('../src/config/env');
const { attachRealtime, closeRealtime, getIo } = require('../src/realtime/realtime.server');
const { createChatClient } = require('../../chat-client');

jest.setTimeout(90_000);

const WAIT_MS = 8000;
const QUIET_MS = 300;

let db;
let httpServer;
let baseUrl;
let category;
let location;
let service;
let maintenance = false;

const actors = {};
const clients = [];

function authorization(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

async function registerActor(key, name) {
  const password = `${name.replace(/\s+/g, '-')}-Password-42`;
  const response = await request(app).post('/api/v1/auth/register').send({
    name,
    email: `${key.toLowerCase()}@chat-client.test`,
    password,
  });
  expect(response.status).toBe(201);
  actors[key] = {
    accessToken: response.body.tokens.accessToken,
    refreshToken: response.body.tokens.refreshToken,
    password,
    user: response.body.user,
  };
}

async function makeProvider(key, businessName) {
  const created = await request(app)
    .post('/api/v1/providers')
    .set(authorization(actors[key]))
    .send({ businessName });
  expect(created.status).toBe(201);

  // The access token was signed before the provider role existed.
  const refreshed = await request(app).post('/api/v1/auth/refresh').send({
    refreshToken: actors[key].refreshToken,
  });
  expect(refreshed.status).toBe(200);
  actors[key].accessToken = refreshed.body.tokens.accessToken;
  actors[key].refreshToken = refreshed.body.tokens.refreshToken;
  actors[key].provider = created.body.provider;
}

async function createConversation(actorKey = 'customer') {
  const response = await request(app)
    .post('/api/v1/conversations')
    .set(authorization(actors[actorKey]))
    .send({ providerId: actors.provider.provider.id });
  expect(response.status).toBe(201);
  return response.body.conversation;
}

async function sendMessage(actor, conversationId, body) {
  const response = await request(app)
    .post(`/api/v1/conversations/${conversationId}/messages`)
    .set(authorization(actor))
    .send({ body });
  expect(response.status).toBe(201);
  return response.body.message;
}

async function readHistory(actor, conversationId) {
  const response = await request(app)
    .get(`/api/v1/conversations/${conversationId}/messages?page=1&limit=100`)
    .set(authorization(actor));
  expect(response.status).toBe(200);
  return response.body.messages;
}

async function createTargetedRequest() {
  const response = await request(app)
    .post('/api/v1/service-requests')
    .set(authorization(actors.customer))
    .send({
      rawQuery: 'Kitchen tap is leaking badly.',
      description: 'Water pooling under the sink.',
      categoryId: category.id,
      locationId: location.id,
      providerId: actors.provider.provider.id,
      serviceId: service.id,
      currency: 'AUD',
      urgency: 'normal',
    });
  expect(response.status).toBe(201);
  return response.body.serviceRequest;
}

async function requestInformation(serviceRequestId, message) {
  const response = await request(app)
    .post(`/api/v1/service-requests/${serviceRequestId}/information-requests`)
    .set(authorization(actors.provider))
    .send({ message });
  expect(response.status).toBe(201);
  return response.body;
}

// Signs a token exactly like token.service does, with a caller-controlled
// expiry, for the same user and roles as the actor's current token.
function signShortLivedToken(actor, expiresIn) {
  const current = jwt.decode(actor.accessToken);
  return jwt.sign(
    { roles: current.roles, type: 'access' },
    getAuthConfig().accessSecret,
    {
      algorithm: 'HS256',
      audience: 'workshop-ai-client',
      expiresIn,
      issuer: 'workshop-ai-api',
      subject: actor.user.id,
    },
  );
}

function waitUntil(condition, label = 'condition', timeoutMs = WAIT_MS) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const timer = setInterval(() => {
      let met = false;
      try {
        met = Boolean(condition());
      } catch (_error) {
        met = false;
      }
      if (met) {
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

function serverSocketsOf(userId) {
  return [...getIo().sockets.sockets.values()].filter((socket) => socket.data.auth.userId === userId);
}

function apiErrorFrom(response) {
  const error = new Error(`HTTP ${response.status}`);
  error.status = response.status;
  error.code = response.body && response.body.error ? response.body.error.code : undefined;
  const retryAfter = Number(response.headers['retry-after']);
  if (Number.isFinite(retryAfter)) error.retryAfterMs = retryAfter * 1000;
  return error;
}

// A chat client for one actor, wired like the web app would wire it: the
// HTTP adapter sends the current token and refreshes once on 401 through the
// same single-flight refresh the socket handling uses.
function createClient(actorKey, { options = {}, accessToken } = {}) {
  const actor = actors[actorKey];
  const state = {
    accessToken: accessToken || actor.accessToken,
    refreshToken: actor.refreshToken,
    refreshFlight: null,
    sockets: [],
  };
  const events = { connection: [], conversations: [], messages: [], activity: [], errors: [] };
  const handle = { actor, state, events };

  function refreshSession() {
    if (!state.refreshFlight) {
      state.refreshFlight = (async () => {
        const response = await request(app).post('/api/v1/auth/refresh').send({
          refreshToken: state.refreshToken,
        });
        if (response.status !== 200) throw apiErrorFrom(response);
        state.accessToken = response.body.tokens.accessToken;
        state.refreshToken = response.body.tokens.refreshToken;
        // Refresh tokens rotate: keep the actor usable for later requests.
        handle.actor.accessToken = state.accessToken;
        handle.actor.refreshToken = state.refreshToken;
      })().finally(() => {
        state.refreshFlight = null;
      });
    }
    return state.refreshFlight;
  }
  const refresh = jest.fn(refreshSession);

  async function get(path, { signal } = {}) {
    const send = () => request(app).get(`/api/v1${path}`).set('Authorization', `Bearer ${state.accessToken}`);
    let response = await send();
    if (response.status === 401) {
      await refresh();
      response = await send();
    }
    if (signal && signal.aborted) {
      const error = new Error('aborted');
      error.name = 'AbortError';
      throw error;
    }
    if (response.status >= 400) throw apiErrorFrom(response);
    return response.body;
  }

  const client = createChatClient({
    socketUrl: baseUrl,
    createSocket: (url, socketOptions) => {
      const socket = connectSocket(url, {
        ...socketOptions,
        transports: ['websocket'],
        reconnectionDelay: 100,
        reconnectionDelayMax: 300,
      });
      state.sockets.push(socket);
      return socket;
    },
    getAccessToken: () => state.accessToken,
    refreshSession: refresh,
    http: { get },
    onConnectionState: (event) => events.connection.push(event),
    onConversations: (event) => events.conversations.push(event),
    onMessages: (event) => events.messages.push(event),
    onActivity: (event) => events.activity.push(event),
    onError: (event) => events.errors.push(event),
    options: {
      pageLimit: 5,
      maxPagesPerPass: 20,
      batchDelayMs: 100,
      checkIntervalMs: 60_000,
      discoveryIntervalMs: 60_000,
      ackTimeoutMs: 3000,
      retryDelaysMs: [200, 500],
      maxReadsPerWindow: 10_000,
      ...options,
    },
  });

  Object.assign(handle, {
    client,
    refresh,
    connection: () => events.connection[events.connection.length - 1] || null,
    messages: () => events.messages[events.messages.length - 1] || null,
    conversations: () => events.conversations[events.conversations.length - 1] || null,
    errorCodes: () => events.errors.map((entry) => entry.code),
    messageIds: () => (handle.messages() ? handle.messages().messages.map((entry) => entry.id) : []),
    conversationIds: () => (handle.conversations()
      ? handle.conversations().conversations.map((entry) => entry.id)
      : []),
  });
  clients.push(handle);
  return handle;
}

async function connected(handle) {
  await waitUntil(() => handle.connection() && handle.connection().status === 'connected', 'connection');
}

async function synced(handle, conversationId) {
  await waitUntil(
    () => handle.messages()
      && handle.messages().conversationId === conversationId
      && handle.messages().sync.status === 'synced'
      && handle.messages().sync.subscribed,
    `synced subscription to ${conversationId}`,
  );
}

async function startSelected(handle, conversationId) {
  handle.client.start({ userId: handle.actor.user.id });
  handle.client.selectConversation(conversationId);
  await connected(handle);
  await synced(handle, conversationId);
}

beforeAll(async () => {
  await installTestSchema();
  db = new Client(getDatabaseConfig());
  await db.connect();

  category = (await db.query(`SELECT id FROM categories WHERE slug = 'plumbing'`)).rows[0];
  location = (
    await db.query(
      `INSERT INTO locations (country_code, city, latitude, longitude)
       VALUES ('AU', 'Sydney', -33.8688, 151.2093) RETURNING id`,
    )
  ).rows[0];

  await registerActor('customer', 'Chat Client Customer');
  await registerActor('other', 'Chat Client Outsider');
  await registerActor('provider', 'Chat Client Provider');
  await makeProvider('provider', 'Chat Client Plumbing');

  const createdService = await request(app)
    .post('/api/v1/services')
    .set(authorization(actors.provider))
    .send({
      categoryId: category.id,
      title: 'Emergency tap repair',
      description: 'Same-day leak repair.',
      priceMinor: 12000,
      currency: 'AUD',
      status: 'active',
    });
  expect(createdService.status).toBe(201);
  service = createdService.body.service;

  httpServer = http.createServer(app);
  attachRealtime(httpServer);
  // Lets a test refuse namespace connections the way an overloaded or
  // restarting server would, without touching authentication.
  getIo().use((socket, next) => (maintenance ? next(new Error('MAINTENANCE')) : next()));
  await new Promise((resolve) => {
    httpServer.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
});

afterEach(() => {
  maintenance = false;
  while (clients.length > 0) {
    clients.pop().client.stop();
  }
  jest.restoreAllMocks();
});

afterAll(async () => {
  // Closing the realtime server also closes httpServer.
  await closeRealtime();
  await closePool();
  if (db) await db.end();
  await dropTestSchema();
});

test('two participants see each other\'s messages live, in server order, exactly once', async () => {
  const conversation = await createConversation();
  const customer = createClient('customer');
  const provider = createClient('provider');
  await startSelected(customer, conversation.id);
  await startSelected(provider, conversation.id);
  expect(customer.messages().messages).toEqual([]);
  expect(customer.conversationIds()).toEqual([conversation.id]);
  expect(provider.conversationIds()).toEqual([conversation.id]);

  const first = await sendMessage(actors.customer, conversation.id, 'Hello provider');
  customer.client.messageSent(conversation.id, first);
  await waitUntil(() => provider.messageIds().includes(first.id), 'delivery to the provider');

  const second = await sendMessage(actors.provider, conversation.id, 'Hello customer');
  provider.client.messageSent(conversation.id, second);
  await waitUntil(() => customer.messageIds().includes(second.id), 'delivery to the customer');
  await settle();

  const history = await readHistory(actors.customer, conversation.id);
  expect(history.map((entry) => entry.id)).toEqual([first.id, second.id]);
  expect(customer.messageIds()).toEqual([first.id, second.id]);
  expect(provider.messageIds()).toEqual([first.id, second.id]);
  expect(customer.messages().messages[1]).toEqual(second);
  expect(customer.messages().sync).toMatchObject({ status: 'synced', subscribed: true });
  expect(provider.events.activity.map((entry) => entry.message.id)).toEqual([first.id, second.id]);
  expect(customer.conversations().conversations[0].updatedAt).toBe(second.sentAt);
  expect(customer.errorCodes()).toEqual([]);
  expect(provider.errorCodes()).toEqual([]);
});

test('messages missed across more than one page while disconnected are recovered on reconnection', async () => {
  const conversation = await createConversation();
  const existing = await sendMessage(actors.customer, conversation.id, 'Before the outage');
  const provider = createClient('provider');
  await startSelected(provider, conversation.id);
  expect(provider.messageIds()).toEqual([existing.id]);

  // The server drops the connection; the client waits for the host.
  serverSocketsOf(actors.provider.user.id).forEach((socket) => socket.disconnect(true));
  await waitUntil(() => provider.connection().reason === 'server_disconnect', 'server disconnect');

  const missed = [];
  for (let i = 1; i <= 12; i += 1) {
    missed.push(await sendMessage(actors.customer, conversation.id, `Missed ${i}`));
  }
  expect(provider.messageIds()).toEqual([existing.id]);

  provider.client.refresh();
  await connected(provider);
  await synced(provider, conversation.id);
  const history = await readHistory(actors.provider, conversation.id);
  expect(history).toHaveLength(13);
  expect(provider.messageIds()).toEqual(history.map((entry) => entry.id));
  expect(provider.messages().sync).toMatchObject({ status: 'synced', total: 13 });
  expect(provider.errorCodes()).toEqual([]);
});

test('a message whose transaction commits late lands in the middle of the history and is recovered', async () => {
  const conversation = await createConversation();
  const customer = createClient('customer', { options: { checkIntervalMs: 400 } });
  await startSelected(customer, conversation.id);

  // A transaction that started earlier holds a message with an earlier
  // sent_at (NOW() is the transaction start) and commits only later.
  const held = new Client(getDatabaseConfig());
  await held.connect();
  let inserted;
  let live;
  try {
    await held.query('BEGIN');
    inserted = await held.query(
      `INSERT INTO messages (conversation_id, sender_id, body)
       VALUES ($1, $2, 'Committed late') RETURNING id, sent_at`,
      [conversation.id, actors.provider.user.id],
    );
    await settle(50);
    live = await sendMessage(actors.provider, conversation.id, 'Committed first');
    await waitUntil(() => customer.messageIds().includes(live.id), 'live delivery');
    await held.query('COMMIT');
  } finally {
    // Ending the client rolls back a transaction that is still open.
    await held.end();
  }
  expect(new Date(inserted.rows[0].sent_at).getTime()).toBeLessThan(Date.parse(live.sentAt));

  // No event was published for the direct insert: the periodic count check
  // notices the missing message and the scan finds it on an earlier page.
  await waitUntil(() => customer.messageIds().includes(inserted.rows[0].id), 'recovery of the late commit');
  await waitUntil(() => customer.messages().sync.status === 'synced', 'synced after recovery');
  const history = await readHistory(actors.customer, conversation.id);
  expect(history.map((entry) => entry.id)).toEqual([inserted.rows[0].id, live.id]);
  expect(customer.messageIds()).toEqual([inserted.rows[0].id, live.id]);
  expect(customer.messages().sync).toMatchObject({ status: 'synced', total: 2 });
});

test('a provider information request reaches the customer as conversation:created and message:new', async () => {
  const serviceRequest = await createTargetedRequest();
  const customer = createClient('customer');
  customer.client.start({ userId: actors.customer.user.id });
  await connected(customer);
  await waitUntil(() => customer.conversations() && customer.conversations().sync.status === 'synced', 'discovery');
  const knownBefore = customer.conversationIds();

  const first = await requestInformation(serviceRequest.id, 'Please send a photo of the tap.');
  await waitUntil(
    () => customer.events.activity.some((entry) => entry.kind === 'message' && entry.message.id === first.message.id),
    'information request delivery',
  );
  expect(customer.events.activity).toEqual([
    {
      kind: 'created',
      conversationId: first.conversation.id,
      serviceRequestId: serviceRequest.id,
      message: null,
    },
    {
      kind: 'message',
      conversationId: first.conversation.id,
      serviceRequestId: serviceRequest.id,
      message: first.message,
    },
  ]);
  expect(customer.conversationIds()).toEqual([first.conversation.id, ...knownBefore]);
  expect(customer.conversations().conversations[0]).toMatchObject({
    id: first.conversation.id,
    serviceRequestId: serviceRequest.id,
    updatedAt: first.message.sentAt,
  });

  customer.client.selectConversation(first.conversation.id);
  await synced(customer, first.conversation.id);
  expect(customer.messageIds()).toEqual([first.message.id]);

  // The conversation exists now: only the message is announced.
  const second = await requestInformation(serviceRequest.id, 'Also the model number, please.');
  await waitUntil(() => customer.messageIds().includes(second.message.id), 'second information request');
  expect(customer.events.activity.filter((entry) => entry.kind === 'created')).toHaveLength(1);
  expect(customer.messageIds()).toEqual([first.message.id, second.message.id]);
});

test('a conversation created over REST with no messages is found by discovery on the other side', async () => {
  const provider = createClient('provider', { options: { discoveryIntervalMs: 400 } });
  provider.client.start({ userId: actors.provider.user.id });
  await connected(provider);
  await waitUntil(() => provider.conversations() && provider.conversations().sync.status === 'synced', 'discovery');
  const knownBefore = provider.conversationIds();

  const conversation = await createConversation();
  expect(provider.conversationIds()).not.toContain(conversation.id);
  await waitUntil(() => provider.conversationIds().includes(conversation.id), 'periodic discovery');
  expect(provider.conversationIds()).toHaveLength(knownBefore.length + 1);
  expect(provider.events.activity).toEqual([]);

  const listed = await request(app)
    .get('/api/v1/conversations?sort=created&page=1&limit=100')
    .set(authorization(actors.provider));
  expect(listed.status).toBe(200);
  expect([...provider.conversationIds()].sort()).toEqual(listed.body.conversations.map((entry) => entry.id).sort());
});

test('a non-participant cannot subscribe or read: the conversation is reported unavailable', async () => {
  const conversation = await createConversation();
  const outsider = createClient('other');
  outsider.client.start({ userId: actors.other.user.id });
  await connected(outsider);
  outsider.client.selectConversation(conversation.id);
  await waitUntil(() => outsider.messages() && outsider.messages().sync.status === 'unavailable', 'unavailable');
  expect(outsider.messages().sync.error).toMatchObject({ code: 'FORBIDDEN' });
  expect(outsider.errorCodes()).toEqual(['CONVERSATION_UNAVAILABLE']);
  expect(outsider.messages().messages).toEqual([]);
});

test('HTTP refuses a non-participant even when the socket cannot connect', async () => {
  maintenance = true;
  const second = await createConversation();
  const stopped = createClient('other');
  stopped.client.selectConversation(second.id);
  stopped.client.start({ userId: actors.other.user.id });
  await waitUntil(() => stopped.messages() && stopped.messages().sync.status === 'unavailable', 'unavailable over HTTP');
  expect(stopped.messages().sync.error).toMatchObject({ status: 403, code: 'FORBIDDEN' });
  expect(stopped.connection().status).not.toBe('connected');
  expect(stopped.messages().messages).toEqual([]);
});

test('while the socket cannot reconnect, history keeps syncing over HTTP; live delivery resumes afterwards', async () => {
  const conversation = await createConversation();
  const customer = createClient('customer', { options: { checkIntervalMs: 400 } });
  await startSelected(customer, conversation.id);

  maintenance = true;
  serverSocketsOf(actors.customer.user.id).forEach((socket) => socket.conn.close());
  await waitUntil(
    () => customer.events.errors.some((entry) => entry.code === 'SOCKET_CONNECT_ERROR' && entry.message === 'MAINTENANCE'),
    'refused reconnection',
  );
  expect(customer.connection().status).not.toBe('connected');

  const first = await sendMessage(actors.provider, conversation.id, 'Sent during the outage');
  await waitUntil(() => customer.messageIds().includes(first.id), 'recovery over HTTP');
  expect(customer.connection().status).not.toBe('connected');
  expect(customer.messages().sync.subscribed).toBe(false);
  expect(customer.refresh).not.toHaveBeenCalled();

  maintenance = false;
  await connected(customer);
  await synced(customer, conversation.id);
  const second = await sendMessage(actors.provider, conversation.id, 'Sent after the outage');
  await waitUntil(() => customer.messageIds().includes(second.id), 'live delivery after the outage');
  expect(customer.messageIds()).toEqual([first.id, second.id]);
});

test('when the access token expires the shared refresh renews it for the socket and the HTTP reads', async () => {
  const conversation = await createConversation();
  // No expiry skew, so the client connects with the 3-second token instead
  // of refreshing it up front.
  const customer = createClient('customer', {
    accessToken: signShortLivedToken(actors.customer, '3s'),
    options: { checkIntervalMs: 60_000, tokenExpirySkewMs: 0 },
  });
  await startSelected(customer, conversation.id);
  expect(customer.refresh).not.toHaveBeenCalled();

  // The server disconnects the socket at expiry; the client refreshes once
  // and reconnects with the new token.
  await waitUntil(() => customer.refresh.mock.calls.length >= 1, 'refresh at expiry', 10_000);
  await waitUntil(
    () => customer.connection().status === 'connected'
      && customer.events.connection.some((entry) => entry.reason === 'token_expired'),
    'reconnection with the refreshed token',
  );
  await synced(customer, conversation.id);
  expect(customer.refresh).toHaveBeenCalledTimes(1);
  expect(jwt.decode(customer.state.accessToken).exp * 1000).toBeGreaterThan(Date.now() + 60_000);

  const live = await sendMessage(actors.provider, conversation.id, 'After the token was renewed');
  await waitUntil(() => customer.messageIds().includes(live.id), 'delivery after renewal');
  customer.client.refresh();
  await waitUntil(() => customer.messages().sync.status === 'synced', 'check with the new token');
  expect(customer.messages().sync).toMatchObject({ status: 'synced', total: 1 });
  expect(customer.errorCodes()).toEqual([]);
});

test('switching accounts starts clean: the old socket is closed and only the new user\'s data is shown', async () => {
  const conversation = await createConversation();
  await sendMessage(actors.customer, conversation.id, 'Customer history');
  const customer = createClient('customer');
  await startSelected(customer, conversation.id);
  expect(customer.messageIds()).toHaveLength(1);
  const customerSocket = customer.state.sockets[0];

  customer.client.stop();
  expect(customer.connection()).toEqual({ status: 'disconnected', reason: 'stopped' });
  expect(customer.messages().messages).toEqual([]);
  expect(customer.conversations().conversations).toEqual([]);
  await waitUntil(() => serverSocketsOf(actors.customer.user.id).length === 0, 'server-side disconnect');
  expect(customerSocket.connected).toBe(false);

  // The same client instance continues as the outsider, who has no access.
  const outsider = actors.other;
  customer.state.accessToken = outsider.accessToken;
  customer.state.refreshToken = outsider.refreshToken;
  customer.actor = outsider;
  customer.client.start({ userId: outsider.user.id, generation: 2 });
  await connected(customer);
  expect(customer.state.sockets).toHaveLength(2);
  expect(customer.client.getState().session).toEqual({ generation: 2, userId: outsider.user.id });
  expect(customer.client.getState().selectedConversationId).toBeNull();
  expect(customer.messages().sync.status).toBe('idle');
  expect(customer.messages().messages).toEqual([]);
  await waitUntil(() => customer.conversations().sync.status === 'synced', 'outsider discovery');
  expect(customer.conversationIds()).toEqual([]);
  expect(serverSocketsOf(outsider.user.id)).toHaveLength(1);
});
