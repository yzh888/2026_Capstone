const crypto = require('node:crypto');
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
const supportRepository = require('../src/repositories/support.repository');
const supportService = require('../src/services/support.service');

jest.setTimeout(60_000);

const EVENT_TIMEOUT_MS = 5000;
// How long to watch for an event that must not arrive.
const QUIET_PERIOD_MS = 300;

let db;
let httpServer;
let baseUrl;
let category;
let location;
let service;

const actors = {};
const openSockets = [];

function authorization(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

async function registerActor(key, name) {
  const password = `${name.replace(/\s+/g, '-')}-Password-42`;
  const response = await request(app).post('/api/v1/auth/register').send({
    name,
    email: `${key.toLowerCase()}@realtime.test`,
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

async function grantAdminRole(key) {
  await db.query(
    `
      INSERT INTO user_roles (user_id, role_id)
      SELECT $1, id FROM roles WHERE code = 'admin'
      ON CONFLICT DO NOTHING
    `,
    [actors[key].user.id],
  );
  const login = await request(app).post('/api/v1/auth/login').send({
    email: actors[key].user.email,
    password: actors[key].password,
  });
  expect(login.status).toBe(200);
  actors[key].accessToken = login.body.tokens.accessToken;
}

async function createConversation(actorKey = 'customer') {
  const response = await request(app)
    .post('/api/v1/conversations')
    .set(authorization(actors[actorKey]))
    .send({ providerId: actors.provider.provider.id });
  expect(response.status).toBe(201);
  return response.body.conversation;
}

function sendMessage(actor, conversationId, body) {
  return request(app)
    .post(`/api/v1/conversations/${conversationId}/messages`)
    .set(authorization(actor))
    .send({ body });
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

function requestInformation(serviceRequestId, message) {
  return request(app)
    .post(`/api/v1/service-requests/${serviceRequestId}/information-requests`)
    .set(authorization(actors.provider))
    .send({ message });
}

async function countMessages(conversationId) {
  const result = await db.query(
    'SELECT COUNT(*)::INTEGER AS count FROM messages WHERE conversation_id = $1',
    [conversationId],
  );
  return result.rows[0].count;
}

// Signs a token exactly like token.service does, but with caller-controlled
// expiry claims. Without `signOptions.expiresIn` or `payload.exp` the token
// has no expiry at all.
function signAccessToken(actor, { payload = {}, signOptions = {} } = {}) {
  return jwt.sign(
    { roles: ['customer'], type: 'access', ...payload },
    getAuthConfig().accessSecret,
    {
      algorithm: 'HS256',
      audience: 'workshop-ai-client',
      issuer: 'workshop-ai-api',
      subject: actor.user.id,
      ...signOptions,
    },
  );
}

function newClient(auth) {
  const socket = connectSocket(baseUrl, {
    auth,
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  openSockets.push(socket);
  return socket;
}

function openSocket(token) {
  return new Promise((resolve, reject) => {
    const socket = newClient({ token });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function expectConnectError(auth) {
  return new Promise((resolve, reject) => {
    const socket = newClient(auth);
    socket.once('connect', () => reject(new Error('The connection was accepted unexpectedly.')));
    socket.once('connect_error', resolve);
  });
}

function emitWithAck(socket, event, payload, timeoutMs = EVENT_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`No acknowledgement for ${event} within ${timeoutMs} ms.`)),
      timeoutMs,
    );
    socket.emit(event, payload, (reply) => {
      clearTimeout(timer);
      resolve(reply);
    });
  });
}

async function subscribe(socket, conversationId) {
  const reply = await emitWithAck(socket, 'conversation:subscribe', { conversationId });
  expect(reply).toEqual({ ok: true, conversationId });
}

// Resolves with the next payload of `event`. Call it before triggering the
// action so the listener is registered in time.
function waitForEvent(socket, event, timeoutMs = EVENT_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`No ${event} event within ${timeoutMs} ms.`));
    }, timeoutMs);

    function onEvent(payload) {
      clearTimeout(timer);
      socket.off(event, onEvent);
      resolve(payload);
    }

    socket.on(event, onEvent);
  });
}

// Records every payload of `event`; listeners are removed in afterEach.
function collect(socket, event) {
  const received = [];
  socket.on(event, (payload) => received.push(payload));
  return received;
}

function waitUntil(condition, timeoutMs = EVENT_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const timer = setInterval(() => {
      if (condition()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - startedAt > timeoutMs) {
        clearInterval(timer);
        reject(new Error(`Condition not met within ${timeoutMs} ms.`));
      }
    }, 20);
  });
}

function waitForDisconnect(socket, timeoutMs = EVENT_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('The socket was not disconnected in time.')),
      timeoutMs,
    );
    socket.once('disconnect', (reason) => {
      clearTimeout(timer);
      resolve(reason);
    });
  });
}

function settle(ms = QUIET_PERIOD_MS) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function deferred() {
  const result = {};
  result.promise = new Promise((resolve, reject) => {
    result.resolve = resolve;
    result.reject = reject;
  });
  return result;
}

// Server-side membership of a conversation room, by socket id.
function roomMembers(conversationId) {
  const room = getIo().sockets.adapter.rooms.get(`conversation:${conversationId}`);
  return room ? [...room] : [];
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

  await registerActor('customer', 'Realtime Customer');
  await registerActor('other', 'Unrelated Customer');
  await registerActor('provider', 'Realtime Provider');
  await registerActor('admin', 'Realtime Admin');
  await registerActor('participantAdmin', 'Participant Admin');

  await makeProvider('provider', 'Realtime Plumbing');
  await grantAdminRole('admin');
  await grantAdminRole('participantAdmin');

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
  await new Promise((resolve) => {
    httpServer.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
});

afterEach(() => {
  jest.restoreAllMocks();
  while (openSockets.length > 0) {
    const socket = openSockets.pop();
    socket.removeAllListeners();
    socket.disconnect();
  }
});

afterAll(async () => {
  // Closing the realtime server also closes httpServer.
  await closeRealtime();
  await closePool();
  if (db) await db.end();
  await dropTestSchema();
});

describe('authenticated connections', () => {
  test('rejects a connection without a token', async () => {
    const error = await expectConnectError({});
    expect(error.message).toBe('INVALID_ACCESS_TOKEN');
  });

  test('rejects a tampered token', async () => {
    const error = await expectConnectError({ token: `${actors.customer.accessToken}x` });
    expect(error.message).toBe('INVALID_ACCESS_TOKEN');
  });

  test('rejects a token that has already expired', async () => {
    const expired = signAccessToken(actors.customer, {
      payload: { exp: Math.floor(Date.now() / 1000) - 60 },
    });
    expect(jwt.decode(expired).exp).toBeLessThan(Date.now() / 1000);

    const error = await expectConnectError({ token: expired });
    expect(error.message).toBe('INVALID_ACCESS_TOKEN');
  });

  test('rejects a correctly signed token that has no expiry', async () => {
    const noExpiry = signAccessToken(actors.customer);
    expect(jwt.decode(noExpiry).exp).toBeUndefined();
    expect(() => jwt.verify(noExpiry, getAuthConfig().accessSecret)).not.toThrow();

    const error = await expectConnectError({ token: noExpiry });
    expect(error.message).toBe('INVALID_ACCESS_TOKEN');
  });

  test('accepts a valid short-lived token and disconnects the socket when it expires', async () => {
    const shortLived = signAccessToken(actors.customer, { signOptions: { expiresIn: '2s' } });
    const socket = await openSocket(shortLived);
    expect(socket.connected).toBe(true);

    const reason = await waitForDisconnect(socket);
    expect(reason).toBe('io server disconnect');
  });

  test('suspending a Customer disconnects their socket and invalidates old connections', async () => {
    await registerActor('suspendedSocketCustomer', 'Suspended Socket Customer');
    const target = actors.suspendedSocketCustomer;
    const oldToken = target.accessToken;

    const targetSocket = await openSocket(oldToken);
    const otherSocket = await openSocket(actors.other.accessToken);
    const disconnected = waitForDisconnect(targetSocket);

    const suspended = await request(app)
      .patch(`/api/v1/admin/customers/${target.user.id}/status`)
      .set(authorization(actors.admin))
      .send({ accountStatus: 'suspended' });

    expect(suspended.status).toBe(200);
    expect(suspended.body.customer.accountStatus).toBe('suspended');
    expect(await disconnected).toBe('io server disconnect');
    expect(targetSocket.connected).toBe(false);
    expect(otherSocket.connected).toBe(true);

    const suspendedConnection = await expectConnectError({ token: oldToken });
    expect(suspendedConnection.message).toBe('INVALID_ACCESS_TOKEN');

    const restored = await request(app)
      .patch(`/api/v1/admin/customers/${target.user.id}/status`)
      .set(authorization(actors.admin))
      .send({ accountStatus: 'active' });

    expect(restored.status).toBe(200);
    expect(restored.body.customer.accountStatus).toBe('active');

    const oldConnectionAfterRestore = await expectConnectError({ token: oldToken });
    expect(oldConnectionAfterRestore.message).toBe('INVALID_ACCESS_TOKEN');

    const login = await request(app).post('/api/v1/auth/login').send({
      email: target.user.email,
      password: target.password,
    });
    expect(login.status).toBe(200);

    const newSocket = await openSocket(login.body.tokens.accessToken);
    expect(newSocket.connected).toBe(true);
  });
});

describe('authorized subscriptions', () => {
  let conversation;

  beforeAll(async () => {
    conversation = await createConversation();
  });

  test('rejects malformed payloads and tolerates a missing acknowledgement', async () => {
    const socket = await openSocket(actors.customer.accessToken);
    const malformed = [
      undefined,
      null,
      'text',
      {},
      { conversationId: 'not-a-uuid' },
      { conversationId: conversation.id, userId: actors.other.user.id },
    ];

    for (const payload of malformed) {
      const reply = await emitWithAck(socket, 'conversation:subscribe', payload);
      expect(reply).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
      expect(JSON.stringify(reply)).not.toMatch(/pg|postgres|relation|column/i);
    }

    const unsubscribeReply = await emitWithAck(socket, 'conversation:unsubscribe', { conversationId: 'nope' });
    expect(unsubscribeReply).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });

    // Without an acknowledgement callback the server must keep serving the
    // same socket.
    socket.emit('conversation:subscribe', 'text');
    socket.emit('conversation:subscribe');
    socket.emit('conversation:unsubscribe', 42);

    const reply = await emitWithAck(socket, 'conversation:subscribe', { conversationId: conversation.id });
    expect(reply).toEqual({ ok: true, conversationId: conversation.id });
  });

  test('denies non-participants and unknown conversations; identity comes from the token only', async () => {
    const socket = await openSocket(actors.other.accessToken);

    const forbidden = await emitWithAck(socket, 'conversation:subscribe', { conversationId: conversation.id });
    expect(forbidden).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });

    const missing = await emitWithAck(socket, 'conversation:subscribe', { conversationId: crypto.randomUUID() });
    expect(missing).toMatchObject({ ok: false, error: { code: 'CONVERSATION_NOT_FOUND' } });
    expect(roomMembers(conversation.id)).not.toContain(socket.id);

    const received = collect(socket, 'message:new');
    const sent = await sendMessage(actors.customer, conversation.id, 'Not for outsiders.');
    expect(sent.status).toBe(201);
    await settle();
    expect(received).toHaveLength(0);
  });

  test('lets a non-participant administrator read but not send, and keeps sending for a participant who is also an administrator', async () => {
    const adminSocket = await openSocket(actors.admin.accessToken);
    const reply = await emitWithAck(adminSocket, 'conversation:subscribe', { conversationId: conversation.id });
    expect(reply).toEqual({ ok: true, conversationId: conversation.id });

    const denied = await sendMessage(actors.admin, conversation.id, 'Administrators cannot send here.');
    expect(denied.status).toBe(403);

    const ownConversation = await createConversation('participantAdmin');
    const sent = await sendMessage(actors.participantAdmin, ownConversation.id, 'Participant with the admin role.');
    expect(sent.status).toBe(201);
  });

  test('reports an authorization query failure without database details and keeps the socket usable', async () => {
    // The administrator is not a recipient, so only the conversation room can
    // deliver to this socket.
    const socket = await openSocket(actors.admin.accessToken);
    jest
      .spyOn(supportService, 'authorizeConversation')
      .mockRejectedValueOnce(new Error('relation "conversations" does not exist'));

    const failed = await emitWithAck(socket, 'conversation:subscribe', { conversationId: conversation.id });
    expect(failed).toEqual({
      ok: false,
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred.' },
    });
    expect(JSON.stringify(failed)).not.toMatch(/relation|does not exist|pg|postgres/i);
    expect(roomMembers(conversation.id)).not.toContain(socket.id);

    const retry = await emitWithAck(socket, 'conversation:subscribe', { conversationId: conversation.id });
    expect(retry).toEqual({ ok: true, conversationId: conversation.id });

    const event = waitForEvent(socket, 'message:new');
    const sent = await sendMessage(actors.customer, conversation.id, 'After a failed authorization query.');
    expect(sent.status).toBe(201);
    expect((await event).message.id).toBe(sent.body.message.id);
  });

  test('unsubscribing leaves the conversation room but keeps the personal room', async () => {
    const providerSocket = await openSocket(actors.provider.accessToken);
    const adminSocket = await openSocket(actors.admin.accessToken);
    await subscribe(providerSocket, conversation.id);
    await subscribe(adminSocket, conversation.id);

    for (const socket of [providerSocket, adminSocket]) {
      const reply = await emitWithAck(socket, 'conversation:unsubscribe', { conversationId: conversation.id });
      expect(reply).toEqual({ ok: true, conversationId: conversation.id });
      expect(roomMembers(conversation.id)).not.toContain(socket.id);
    }

    const providerEvent = waitForEvent(providerSocket, 'message:new');
    const adminReceived = collect(adminSocket, 'message:new');
    const sent = await sendMessage(actors.customer, conversation.id, 'After unsubscribing.');
    expect(sent.status).toBe(201);

    // The provider is the recipient, so the personal room still delivers.
    expect((await providerEvent).message.id).toBe(sent.body.message.id);
    // The administrator only had the conversation room, which was left.
    await settle();
    expect(adminReceived).toHaveLength(0);
  });

  test('an unsubscribe that arrives while authorization is pending decides the final membership', async () => {
    const socket = await openSocket(actors.admin.accessToken);
    const pendingAuthorization = deferred();
    const authorize = jest
      .spyOn(supportService, 'authorizeConversation')
      .mockImplementationOnce(() => pendingAuthorization.promise);

    const subscribeReply = emitWithAck(socket, 'conversation:subscribe', { conversationId: conversation.id });
    await waitUntil(() => authorize.mock.calls.length === 1);

    const unsubscribeReply = await emitWithAck(socket, 'conversation:unsubscribe', { conversationId: conversation.id });
    expect(unsubscribeReply).toEqual({ ok: true, conversationId: conversation.id });

    pendingAuthorization.resolve({ isParticipant: false });
    expect(await subscribeReply).toMatchObject({ ok: false, error: { code: 'SUBSCRIPTION_SUPERSEDED' } });
    expect(roomMembers(conversation.id)).not.toContain(socket.id);

    const received = collect(socket, 'message:new');
    const sent = await sendMessage(actors.customer, conversation.id, 'Sent after the superseded subscribe.');
    expect(sent.status).toBe(201);
    await settle();
    expect(received).toHaveLength(0);

    // A later subscribe, authorized normally, works as usual.
    const again = await emitWithAck(socket, 'conversation:subscribe', { conversationId: conversation.id });
    expect(again).toEqual({ ok: true, conversationId: conversation.id });
    expect(roomMembers(conversation.id)).toContain(socket.id);
  });

  test('the newest of several pending subscribes decides the final membership', async () => {
    const socket = await openSocket(actors.admin.accessToken);
    const first = deferred();
    const second = deferred();
    const authorize = jest
      .spyOn(supportService, 'authorizeConversation')
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);

    const firstReply = emitWithAck(socket, 'conversation:subscribe', { conversationId: conversation.id });
    await waitUntil(() => authorize.mock.calls.length === 1);
    const secondReply = emitWithAck(socket, 'conversation:subscribe', { conversationId: conversation.id });
    await waitUntil(() => authorize.mock.calls.length === 2);

    // The older request finishes first and must not join: a newer one exists.
    first.resolve({ isParticipant: false });
    expect(await firstReply).toMatchObject({ ok: false, error: { code: 'SUBSCRIPTION_SUPERSEDED' } });
    expect(roomMembers(conversation.id)).not.toContain(socket.id);

    second.resolve({ isParticipant: false });
    expect(await secondReply).toEqual({ ok: true, conversationId: conversation.id });
    expect(roomMembers(conversation.id)).toContain(socket.id);

    const event = waitForEvent(socket, 'message:new');
    const sent = await sendMessage(actors.customer, conversation.id, 'Delivered to the latest subscription.');
    expect(sent.status).toBe(201);
    expect((await event).message.id).toBe(sent.body.message.id);
  });

  test('uses one lowercase conversation id for rooms, acknowledgements and events whatever the request casing', async () => {
    const own = await createConversation();
    const upperCaseId = own.id.toUpperCase();
    expect(upperCaseId).not.toBe(own.id);

    // The administrator is not a recipient: only the conversation room can
    // deliver to this socket, so personal-room delivery cannot hide a
    // mismatched room name.
    const adminSocket = await openSocket(actors.admin.accessToken);
    const providerSocket = await openSocket(actors.provider.accessToken);

    const subscribed = await emitWithAck(adminSocket, 'conversation:subscribe', { conversationId: upperCaseId });
    expect(subscribed).toEqual({ ok: true, conversationId: own.id });
    expect(roomMembers(own.id)).toContain(adminSocket.id);
    expect(getIo().sockets.adapter.rooms.has(`conversation:${upperCaseId}`)).toBe(false);

    const adminEvent = waitForEvent(adminSocket, 'message:new');
    const providerEvent = waitForEvent(providerSocket, 'message:new');
    const sent = await sendMessage(actors.customer, upperCaseId, 'Sent through an uppercase path id.');
    expect(sent.status).toBe(201);
    expect(sent.body.message.conversationId).toBe(own.id);

    const received = await adminEvent;
    expect(received.conversationId).toBe(own.id);
    expect(received.message).toMatchObject({ id: sent.body.message.id, conversationId: own.id });
    expect((await providerEvent).conversationId).toBe(own.id);

    const left = await emitWithAck(adminSocket, 'conversation:unsubscribe', { conversationId: upperCaseId });
    expect(left).toEqual({ ok: true, conversationId: own.id });
    expect(roomMembers(own.id)).not.toContain(adminSocket.id);

    const adminAfter = collect(adminSocket, 'message:new');
    const providerAfter = waitForEvent(providerSocket, 'message:new');
    const second = await sendMessage(actors.customer, upperCaseId, 'After unsubscribing with the uppercase id.');
    expect(second.status).toBe(201);
    expect((await providerAfter).message.id).toBe(second.body.message.id);
    await settle();
    expect(adminAfter).toHaveLength(0);
  });
});

describe('live delivery after commit', () => {
  test('delivers a committed chat message exactly once per socket', async () => {
    const conversation = await createConversation();
    const providerSubscribed = await openSocket(actors.provider.accessToken);
    const providerPersonalOnly = await openSocket(actors.provider.accessToken);
    const customerSubscribed = await openSocket(actors.customer.accessToken);
    const outsider = await openSocket(actors.other.accessToken);
    await subscribe(providerSubscribed, conversation.id);
    await subscribe(customerSubscribed, conversation.id);

    const received = {
      providerSubscribed: collect(providerSubscribed, 'message:new'),
      providerPersonalOnly: collect(providerPersonalOnly, 'message:new'),
      customerSubscribed: collect(customerSubscribed, 'message:new'),
      outsider: collect(outsider, 'message:new'),
    };

    const sent = await sendMessage(actors.customer, conversation.id, 'Hello provider');
    expect(sent.status).toBe(201);
    await waitUntil(() => (
      received.providerSubscribed.length >= 1
      && received.providerPersonalOnly.length >= 1
      && received.customerSubscribed.length >= 1
    ));
    await settle();

    // Subscribed and in the personal room: still exactly one event.
    expect(received.providerSubscribed).toHaveLength(1);
    expect(received.providerSubscribed[0]).toEqual({
      conversationId: conversation.id,
      message: expect.objectContaining({
        id: sent.body.message.id,
        conversationId: conversation.id,
        senderId: actors.customer.user.id,
        body: 'Hello provider',
      }),
    });
    expect(received.providerPersonalOnly).toHaveLength(1);
    // The sender's own subscribed socket receives its message once.
    expect(received.customerSubscribed).toHaveLength(1);
    expect(received.outsider).toHaveLength(0);
  });

  test('introduces a conversation the recipient has never opened through message:new', async () => {
    const providerSocket = await openSocket(actors.provider.accessToken);
    const event = waitForEvent(providerSocket, 'message:new');

    const conversation = await createConversation();
    const sent = await sendMessage(actors.customer, conversation.id, 'First message of a new conversation.');
    expect(sent.status).toBe(201);

    // A client that does not recognise conversationId refreshes its
    // conversation list; no separate event is sent for this case.
    const received = await event;
    expect(received.conversationId).toBe(conversation.id);
    expect(received.message.id).toBe(sent.body.message.id);
  });

  test('delivers a provider information request to a customer who has not subscribed', async () => {
    const serviceRequest = await createTargetedRequest();
    const customerSocket = await openSocket(actors.customer.accessToken);
    const createdEvent = waitForEvent(customerSocket, 'conversation:created');
    const messageEvent = waitForEvent(customerSocket, 'message:new');

    const first = await requestInformation(serviceRequest.id, 'Please send a photo of the tap.');
    expect(first.status).toBe(201);

    const created = await createdEvent;
    expect(created.conversation).toMatchObject({
      id: first.body.conversation.id,
      serviceRequestId: serviceRequest.id,
      customerId: actors.customer.user.id,
      providerId: actors.provider.provider.id,
    });
    const message = await messageEvent;
    expect(message).toMatchObject({
      conversationId: first.body.conversation.id,
      message: { id: first.body.message.id, body: 'Please send a photo of the tap.' },
    });

    // The conversation already exists now, so only the message is announced.
    const createdAgain = collect(customerSocket, 'conversation:created');
    const secondMessage = waitForEvent(customerSocket, 'message:new');
    const second = await requestInformation(serviceRequest.id, 'Also the model number, please.');
    expect(second.status).toBe(201);
    expect((await secondMessage).message.id).toBe(second.body.message.id);
    await settle();
    expect(createdAgain).toHaveLength(0);
  });
});

describe('failures never produce partial delivery', () => {
  test('rolls back a chat message and publishes nothing when its transaction fails', async () => {
    const conversation = await createConversation();
    const providerSocket = await openSocket(actors.provider.accessToken);
    await subscribe(providerSocket, conversation.id);
    const received = collect(providerSocket, 'message:new');

    jest
      .spyOn(supportRepository, 'createNotification')
      .mockRejectedValueOnce(new Error('notification insert failed'));

    const failed = await sendMessage(actors.customer, conversation.id, 'Should be rolled back.');
    expect(failed.status).toBe(500);
    expect(await countMessages(conversation.id)).toBe(0);
    await settle();
    expect(received).toHaveLength(0);
  });

  test('rolls back an information request and publishes nothing when its transaction fails', async () => {
    const serviceRequest = await createTargetedRequest();
    const customerSocket = await openSocket(actors.customer.accessToken);
    const created = collect(customerSocket, 'conversation:created');
    const messages = collect(customerSocket, 'message:new');

    jest
      .spyOn(supportRepository, 'createNotification')
      .mockRejectedValueOnce(new Error('notification insert failed'));

    const failed = await requestInformation(serviceRequest.id, 'Should be rolled back.');
    expect(failed.status).toBe(500);

    const conversations = await db.query(
      'SELECT id FROM conversations WHERE service_request_id = $1',
      [serviceRequest.id],
    );
    expect(conversations.rowCount).toBe(0);
    await settle();
    expect(created).toHaveLength(0);
    expect(messages).toHaveLength(0);
  });

  test('keeps the chat REST response successful when the emit operation fails', async () => {
    const conversation = await createConversation();
    const providerSocket = await openSocket(actors.provider.accessToken);
    await subscribe(providerSocket, conversation.id);
    const received = collect(providerSocket, 'message:new');

    jest.spyOn(getIo(), 'to').mockImplementationOnce(() => ({
      emit() {
        throw new Error('emit failed');
      },
    }));

    const sent = await sendMessage(actors.customer, conversation.id, 'Committed despite the emit failure.');
    expect(sent.status).toBe(201);
    expect(await countMessages(conversation.id)).toBe(1);
    await settle();
    expect(received).toHaveLength(0);

    // Delivery works again for the next message.
    const event = waitForEvent(providerSocket, 'message:new');
    const next = await sendMessage(actors.customer, conversation.id, 'Delivered again.');
    expect(next.status).toBe(201);
    expect((await event).message.id).toBe(next.body.message.id);
  });

  test('keeps the information request REST response successful when the emit operation fails', async () => {
    const serviceRequest = await createTargetedRequest();
    const customerSocket = await openSocket(actors.customer.accessToken);
    const created = collect(customerSocket, 'conversation:created');
    const messages = collect(customerSocket, 'message:new');

    jest.spyOn(getIo(), 'to').mockImplementation(() => ({
      emit() {
        throw new Error('emit failed');
      },
    }));

    const response = await requestInformation(serviceRequest.id, 'Committed despite the emit failure.');
    expect(response.status).toBe(201);
    expect(await countMessages(response.body.conversation.id)).toBe(1);
    await settle();
    expect(created).toHaveLength(0);
    expect(messages).toHaveLength(0);
  });
});
