const crypto = require('node:crypto');
const { dropTestSchema, installTestSchema, testSchema } = require('./helpers/test-schema');

process.env.PUSH_NOTIFICATIONS_ENABLED = 'false';

const request = require('supertest');
const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool, getPool, withTransaction } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');
const { createPushWorker } = require('../src/jobs/push-notifications');
const pushRepository = require('../src/repositories/push.repository');
const supportRepository = require('../src/repositories/support.repository');
const { createNotification } = require('../src/services/notification.service');
const { checkClaimedReceipts } = require('../src/services/push-delivery.service');
const { createTokenPair } = require('../src/services/token.service');

jest.setTimeout(60_000);

// Test-side SQL always names the temporary schema explicitly.
const DEVICES = `"${testSchema}".push_devices`;
const DELIVERIES = `"${testSchema}".push_deliveries`;
const NOTIFICATIONS = `"${testSchema}".notifications`;
const WORKER_CONFIG = {
  batchSize: 10,
  leaseMs: 60_000,
  pollIntervalMs: 60_000,
  timeoutMs: 1000,
  maxAttempts: 3,
  retryBaseMs: 1000,
  receiptDelayMs: 1000,
  maxReceiptAttempts: 2,
};

let db;
let sequence = 0;

function adminDatabaseConfig() {
  const config = { ...getDatabaseConfig() };
  delete config.options;
  return config;
}

function syntheticToken() {
  return `ExponentPushToken[synthetic${crypto.randomBytes(8).toString('hex')}]`;
}

async function insertUser(label, role = 'customer') {
  sequence += 1;
  const result = await db.query(
    'INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id',
    [`${label}-${sequence}@push.test`, `${label} ${sequence}`],
  );
  const userId = result.rows[0].id;
  await db.query(
    `INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = $2`,
    [userId, role],
  );
  return userId;
}

function bearer(userId, roles = ['customer']) {
  const { accessToken } = createTokenPair({ id: userId, roles }).response;
  return { Authorization: `Bearer ${accessToken}` };
}

function register(userId, installationId, body) {
  return request(app).put(`/api/v1/push-devices/${installationId}`).set(bearer(userId)).send(body);
}

async function registerDevice(userId, { installationId = crypto.randomUUID(), pushToken = syntheticToken() } = {}) {
  const response = await register(userId, installationId, { platform: 'ios', pushToken });
  expect([200, 201]).toContain(response.status);
  return { installationId, pushToken };
}

async function deliveriesFor(notificationId) {
  const result = await db.query(
    `SELECT d.*, dev.installation_id
     FROM ${DELIVERIES} d JOIN ${DEVICES} dev ON dev.id = d.device_id
     WHERE d.notification_id = $1 ORDER BY dev.installation_id`,
    [notificationId],
  );
  return result.rows;
}

async function deviceRow(installationId) {
  const result = await db.query(`SELECT * FROM ${DEVICES} WHERE installation_id = $1`, [installationId]);
  return result.rows[0];
}

async function notify(userId, payload = {}) {
  return createNotification(userId, 'booking_confirmed', {
    metadata: { bookingId: crypto.randomUUID() },
    ...payload,
  });
}

async function makeAllDue() {
  await db.query(`UPDATE ${DELIVERIES} SET next_attempt_at = NOW() WHERE status IN ('pending', 'ticketed')`);
}

function okTickets(messages) {
  return messages.map(() => ({ status: 'ok', id: crypto.randomUUID() }));
}

function fakeClient({ send, getReceipts } = {}) {
  return {
    send: jest.fn(send || (async (messages) => okTickets(messages))),
    getReceipts: jest.fn(getReceipts || (async (ids) => Object.fromEntries(ids.map((id) => [id, { status: 'ok' }])))),
  };
}

function pushError(code, retryable) {
  return Object.assign(new Error(code), { code, retryable });
}

function quietLogger() {
  return { log: jest.fn(), error: jest.fn() };
}

function worker(pushClient, logger = quietLogger(), config = WORKER_CONFIG) {
  return createPushWorker({ config, pushClient, logger });
}

async function schemaUsedFor(connection) {
  const result = await connection.query(
    `SELECT n.nspname AS schema_name
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.oid = to_regclass('push_deliveries')`,
  );
  return result.rows[0]?.schema_name ?? null;
}

beforeAll(async () => {
  await installTestSchema();
  db = new Client(adminDatabaseConfig());
  await db.connect();
  await db.query(`SET search_path TO "${testSchema}", public`);

  for (const connection of [db, getPool()]) {
    const schema = await schemaUsedFor(connection);
    if (schema !== testSchema) {
      throw new Error(`push_deliveries resolved to schema ${schema}, not the temporary test schema.`);
    }
  }
});

beforeEach(async () => {
  process.env.PUSH_NOTIFICATIONS_ENABLED = 'true';
  await db.query(`DELETE FROM ${DELIVERIES}`);
});

afterAll(async () => {
  process.env.PUSH_NOTIFICATIONS_ENABLED = 'false';
  if (db) await db.end();
  await closePool();
  await dropTestSchema();
});

test('every test connection uses the temporary schema', async () => {
  expect(testSchema).toMatch(/^workshop_ai_test_/);
  await expect(schemaUsedFor(db)).resolves.toBe(testSchema);
  await expect(schemaUsedFor(getPool())).resolves.toBe(testSchema);
});

describe('device registration API', () => {
  test('requires authentication', async () => {
    const id = crypto.randomUUID();
    await request(app).get('/api/v1/push-devices').expect(401);
    await request(app).put(`/api/v1/push-devices/${id}`).send({ platform: 'ios', pushToken: syntheticToken() }).expect(401);
    await request(app).delete(`/api/v1/push-devices/${id}`).expect(401);
  });

  test.each([
    ['a non-UUID installation id', 'phone-0400000000', { platform: 'ios', pushToken: 'ExponentPushToken[abcdefghijklmn]' }],
    ['an unknown platform', null, { platform: 'web', pushToken: 'ExponentPushToken[abcdefghijklmn]' }],
    ['a token that is not an Expo token', null, { platform: 'ios', pushToken: 'apns-device-token-1234567890' }],
    ['a token with unsafe characters', null, { platform: 'android', pushToken: 'ExponentPushToken[abc<script>defghij]' }],
    ['extra fields', null, { platform: 'ios', pushToken: 'ExponentPushToken[abcdefghijklmn]', userId: crypto.randomUUID() }],
    ['a missing token', null, { platform: 'ios' }],
  ])('rejects %s', async (_label, installationId, body) => {
    const userId = await insertUser('validation');
    const response = await register(userId, installationId || crypto.randomUUID(), body);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('registers once, repeats idempotently and never returns the full token', async () => {
    const userId = await insertUser('register');
    const installationId = crypto.randomUUID();
    const pushToken = 'ExponentPushToken[syntheticAbCdEf123456]';

    const first = await register(userId, installationId, { platform: 'ios', pushToken });
    const second = await register(userId, installationId, { platform: 'ios', pushToken });

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(first.body.device).toEqual({
      installationId,
      platform: 'ios',
      pushTokenPreview: 'ExponentPushToken[...3456]',
      lastRegisteredAt: expect.any(String),
      createdAt: expect.any(String),
    });
    expect(first.body.pushEnabled).toBe(true);
    expect(JSON.stringify([first.body, second.body])).not.toContain('syntheticAbCdEf');

    const count = await db.query(`SELECT COUNT(*)::int AS n FROM ${DEVICES} WHERE installation_id = $1`, [installationId]);
    expect(count.rows[0].n).toBe(1);
  });

  test('keeps several devices for one user and lists only that user\'s active devices', async () => {
    const userId = await insertUser('multi');
    const other = await insertUser('other');
    const phone = await registerDevice(userId);
    const tablet = await registerDevice(userId);
    await registerDevice(other);

    const response = await request(app).get('/api/v1/push-devices').set(bearer(userId)).expect(200);
    expect(response.body.devices.map((d) => d.installationId).sort()).toEqual(
      [phone.installationId, tablet.installationId].sort(),
    );
    expect(JSON.stringify(response.body)).not.toContain(phone.pushToken);
  });

  test('updates the token of an existing installation, and later pushes use the new token', async () => {
    const userId = await insertUser('token-update');
    const device = await registerDevice(userId);
    const newToken = syntheticToken();
    await registerDevice(userId, { installationId: device.installationId, pushToken: newToken });

    expect((await deviceRow(device.installationId)).push_token).toBe(newToken);

    await notify(userId);
    const client = fakeClient();
    await worker(client).runOnce();
    expect(client.send.mock.calls[0][0].map((m) => m.to)).toEqual([newToken]);
  });

  test('a token that moves to a new installation switches off the old one', async () => {
    const userId = await insertUser('reinstall');
    const old = await registerDevice(userId);
    const fresh = await registerDevice(userId, { pushToken: old.pushToken });

    expect((await deviceRow(old.installationId)).disabled_reason).toBe('TOKEN_MOVED');
    expect((await deviceRow(fresh.installationId)).disabled_at).toBeNull();

    const notification = await notify(userId);
    const rows = await deliveriesFor(notification.id);
    expect(rows.map((r) => r.installation_id)).toEqual([fresh.installationId]);
  });

  test('switching account on a device cancels the previous account\'s waiting pushes', async () => {
    const alice = await insertUser('alice');
    const bob = await insertUser('bob');
    const device = await registerDevice(alice);
    const aliceNotification = await notify(alice);

    await registerDevice(bob, { installationId: device.installationId, pushToken: device.pushToken });

    const [cancelled] = await deliveriesFor(aliceNotification.id);
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.last_error_code).toBe('DEVICE_REASSIGNED');

    const bobNotification = await notify(bob);
    const client = fakeClient();
    await worker(client).runOnce();
    const sentIds = client.send.mock.calls.flatMap(([messages]) => messages.map((m) => m.data.notificationId));
    expect(sentIds).toEqual([bobNotification.id]);
  });

  test('a stale pending task is still not sent after the device changed account', async () => {
    const alice = await insertUser('alice-stale');
    const bob = await insertUser('bob-stale');
    const device = await registerDevice(alice);
    const notification = await notify(alice);
    // Simulates a reassignment that bypassed the API cancellation.
    await db.query(`UPDATE ${DEVICES} SET user_id = $1 WHERE installation_id = $2`, [bob, device.installationId]);

    const client = fakeClient();
    await worker(client).runOnce();

    expect(client.send).not.toHaveBeenCalled();
    const [row] = await deliveriesFor(notification.id);
    expect(row.status).toBe('cancelled');
    expect(row.last_error_code).toBe('DEVICE_REASSIGNED');
  });

  test('logout unbinding is idempotent and cancels waiting pushes', async () => {
    const userId = await insertUser('logout');
    const device = await registerDevice(userId);
    const notification = await notify(userId);

    await request(app).delete(`/api/v1/push-devices/${device.installationId}`).set(bearer(userId)).expect(204);
    await request(app).delete(`/api/v1/push-devices/${device.installationId}`).set(bearer(userId)).expect(204);

    expect((await deviceRow(device.installationId)).disabled_reason).toBe('UNREGISTERED');
    const [row] = await deliveriesFor(notification.id);
    expect(row.status).toBe('cancelled');

    const later = await notify(userId);
    expect(await deliveriesFor(later.id)).toEqual([]);
  });

  test('a user cannot unbind another user\'s device', async () => {
    const owner = await insertUser('owner');
    const intruder = await insertUser('intruder');
    const device = await registerDevice(owner);

    await request(app).delete(`/api/v1/push-devices/${device.installationId}`).set(bearer(intruder)).expect(204);
    expect((await deviceRow(device.installationId)).disabled_at).toBeNull();
  });
});

describe('queueing push tasks with notifications', () => {
  test('push is off by default: no task is queued and in-app notifications still work', async () => {
    process.env.PUSH_NOTIFICATIONS_ENABLED = 'false';
    const userId = await insertUser('disabled');
    await registerDevice(userId);

    const notification = await notify(userId);
    expect(notification).toMatchObject({ type: 'booking_confirmed', readAt: null });
    expect(await deliveriesFor(notification.id)).toEqual([]);

    const list = await request(app).get('/api/v1/notifications').set(bearer(userId)).expect(200);
    expect(list.body.notifications.map((n) => n.id)).toContain(notification.id);
    await request(app).patch(`/api/v1/notifications/${notification.id}/read`).set(bearer(userId)).expect(200);
  });

  test('queues one task per active device', async () => {
    const userId = await insertUser('fanout');
    await registerDevice(userId);
    await registerDevice(userId);

    const notification = await notify(userId);
    const rows = await deliveriesFor(notification.id);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.status === 'pending' && r.user_id === userId)).toBe(true);
  });

  test('a repeated notification with the same dedupe key creates no extra task', async () => {
    const userId = await insertUser('dedupe');
    await registerDevice(userId);

    const first = await notify(userId, { dedupeKey: 'synthetic:dedupe' });
    const second = await notify(userId, { dedupeKey: 'synthetic:dedupe' });

    expect(second).toBeNull();
    expect(await deliveriesFor(first.id)).toHaveLength(1);
  });

  test('the database refuses a second task for the same notification and device', async () => {
    const userId = await insertUser('unique');
    await registerDevice(userId);
    const notification = await notify(userId);
    const [row] = await deliveriesFor(notification.id);

    await expect(
      db.query(`INSERT INTO ${DELIVERIES} (notification_id, device_id, user_id) VALUES ($1, $2, $3)`, [
        notification.id,
        row.device_id,
        userId,
      ]),
    ).rejects.toMatchObject({ code: '23505' });
  });

  test('a rolled-back business transaction leaves neither notification nor task', async () => {
    const userId = await insertUser('rollback');
    await registerDevice(userId);
    let notificationId;

    await expect(
      withTransaction(async (client) => {
        const notification = await supportRepository.createNotification(
          userId,
          { type: 'quote_received', title: 'New quote', body: 'Synthetic body.', metadata: {} },
          client,
        );
        notificationId = notification.id;
        throw new Error('later step failed');
      }),
    ).rejects.toThrow('later step failed');

    const left = await db.query(`SELECT COUNT(*)::int AS n FROM ${NOTIFICATIONS} WHERE id = $1`, [notificationId]);
    expect(left.rows[0].n).toBe(0);
    expect(await deliveriesFor(notificationId)).toEqual([]);
  });

  test('an existing business flow (chat message) queues a push for the recipient', async () => {
    const customer = await insertUser('chat-customer');
    const providerUser = await insertUser('chat-provider', 'provider');
    const provider = await db.query(
      `INSERT INTO providers (user_id, business_name) VALUES ($1, 'Synthetic Plumbing') RETURNING id`,
      [providerUser],
    );
    await registerDevice(providerUser);

    const conversation = await request(app)
      .post('/api/v1/conversations')
      .set(bearer(customer))
      .send({ providerId: provider.rows[0].id })
      .expect(201);
    const conversationId = conversation.body.conversation.id;
    await request(app)
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set(bearer(customer))
      .send({ body: 'Synthetic private text: my address is 1 Example Street.' })
      .expect(201);

    const notification = await db.query(
      `SELECT * FROM ${NOTIFICATIONS} WHERE user_id = $1 AND type = 'message_received'`,
      [providerUser],
    );
    expect(await deliveriesFor(notification.rows[0].id)).toHaveLength(1);

    const client = fakeClient();
    await worker(client).runOnce();
    const [message] = client.send.mock.calls[0][0];
    expect(JSON.stringify(message)).not.toContain('Example Street');
    expect(message.data).toEqual({
      v: 1,
      notificationId: notification.rows[0].id,
      type: 'message_received',
      target: 'conversation',
      conversationId,
    });
  });
});

describe('push worker', () => {
  test('sends a privacy-safe message, then marks it delivered from the receipt', async () => {
    const userId = await insertUser('happy');
    const device = await registerDevice(userId);
    const bookingId = crypto.randomUUID();
    const notification = await supportRepository.createNotification(userId, {
      type: 'payment_succeeded',
      title: 'Payment successful',
      body: 'Payment of 1250.00 TRY was received from Synthetic Customer.',
      metadata: {
        bookingId,
        paymentId: 'not-a-uuid',
        providerId: crypto.randomUUID(),
        url: 'https://evil.example/phish',
        amountMinor: 125000,
      },
    });

    const client = fakeClient();
    const run = worker(client);
    const first = await run.runOnce();

    expect(first.sends).toEqual({ ticketed: 1 });
    const [message] = client.send.mock.calls[0][0];
    expect(message).toEqual({
      to: device.pushToken,
      title: 'Payment update',
      body: 'There is an update on a payment.',
      sound: 'default',
      data: { v: 1, notificationId: notification.id, type: 'payment_succeeded', target: 'booking', bookingId },
    });

    let [row] = await deliveriesFor(notification.id);
    expect(row.status).toBe('ticketed');
    expect(row.ticket_id).toEqual(expect.any(String));
    expect(client.getReceipts).not.toHaveBeenCalled();

    await makeAllDue();
    const second = await run.runOnce();
    expect(second.receipts).toEqual({ delivered: 1 });
    [row] = await deliveriesFor(notification.id);
    expect(row.status).toBe('delivered');
    expect(row.finished_at).not.toBeNull();
  });

  test('a timeout is retried with backoff and fails after the attempt limit', async () => {
    const userId = await insertUser('timeout');
    await registerDevice(userId);
    const notification = await notify(userId);
    const client = fakeClient({
      send: async () => {
        throw pushError('PUSH_TIMEOUT', true);
      },
    });
    const run = worker(client);

    await run.runOnce();
    let [row] = await deliveriesFor(notification.id);
    expect(row).toMatchObject({ status: 'pending', attempt_count: 1, last_error_code: 'PUSH_TIMEOUT' });
    expect(new Date(row.next_attempt_at).getTime()).toBeGreaterThan(Date.now());

    await run.runOnce();
    expect(client.send).toHaveBeenCalledTimes(1);

    for (let attempt = 2; attempt <= WORKER_CONFIG.maxAttempts; attempt += 1) {
      await makeAllDue();
      await run.runOnce();
    }
    [row] = await deliveriesFor(notification.id);
    expect(row).toMatchObject({ status: 'failed', attempt_count: 3, last_error_code: 'PUSH_TIMEOUT' });

    await makeAllDue();
    await run.runOnce();
    expect(client.send).toHaveBeenCalledTimes(3);
  });

  test('a permanent request error fails at once', async () => {
    const userId = await insertUser('permanent');
    await registerDevice(userId);
    const notification = await notify(userId);
    const client = fakeClient({
      send: async () => {
        throw pushError('PUSH_REQUEST_REJECTED', false);
      },
    });

    await worker(client).runOnce();
    const [row] = await deliveriesFor(notification.id);
    expect(row).toMatchObject({ status: 'failed', attempt_count: 1, last_error_code: 'PUSH_REQUEST_REJECTED' });
  });

  test('ticket errors: rate limit is retried, other Expo errors fail permanently', async () => {
    const userId = await insertUser('ticket-errors');
    await registerDevice(userId);
    await registerDevice(userId);
    const notification = await notify(userId);
    const client = fakeClient({
      send: async () => [
        { status: 'error', message: 'synthetic', details: { error: 'MessageRateExceeded' } },
        { status: 'error', message: 'synthetic', details: { error: 'MessageTooBig' } },
      ],
    });

    await worker(client).runOnce();
    const rows = await deliveriesFor(notification.id);
    expect(rows.map((r) => [r.status, r.last_error_code]).sort()).toEqual([
      ['failed', 'MessageTooBig'],
      ['pending', 'MessageRateExceeded'],
    ]);
  });

  test('DeviceNotRegistered on a ticket switches the device off and cancels its other tasks', async () => {
    const userId = await insertUser('gone');
    const device = await registerDevice(userId);
    const first = await notify(userId);
    const client = fakeClient({
      send: async (messages) =>
        messages.map(() => ({ status: 'error', message: 'synthetic', details: { error: 'DeviceNotRegistered' } })),
    });
    const run = worker(client, quietLogger(), { ...WORKER_CONFIG, batchSize: 1 });

    await run.runOnce();
    const second = await notify(userId);

    expect((await deviceRow(device.installationId)).disabled_reason).toBe('DEVICE_NOT_REGISTERED');
    expect((await deliveriesFor(first.id))[0]).toMatchObject({ status: 'failed', last_error_code: 'DeviceNotRegistered' });
    expect(await deliveriesFor(second.id)).toEqual([]);
  });

  test('a device registered again after the send keeps its new token', async () => {
    const userId = await insertUser('re-registered');
    const device = await registerDevice(userId);
    const notification = await notify(userId);
    const newToken = syntheticToken();
    const client = fakeClient({
      send: async (messages) => {
        await registerDevice(userId, { installationId: device.installationId, pushToken: newToken });
        return messages.map(() => ({ status: 'error', details: { error: 'DeviceNotRegistered' } }));
      },
    });

    await worker(client).runOnce();
    expect((await deliveriesFor(notification.id))[0].status).toBe('failed');
    expect(await deviceRow(device.installationId)).toMatchObject({ disabled_at: null, push_token: newToken });
  });

  test('DeviceNotRegistered on a receipt switches the device off', async () => {
    const userId = await insertUser('receipt-gone');
    const device = await registerDevice(userId);
    const notification = await notify(userId);
    const client = fakeClient({
      getReceipts: async (ids) =>
        Object.fromEntries(ids.map((id) => [id, { status: 'error', details: { error: 'DeviceNotRegistered' } }])),
    });
    const run = worker(client);

    await run.runOnce();
    await makeAllDue();
    await run.runOnce();

    expect((await deliveriesFor(notification.id))[0]).toMatchObject({ status: 'failed', last_error_code: 'DeviceNotRegistered' });
    expect((await deviceRow(device.installationId)).disabled_reason).toBe('DEVICE_NOT_REGISTERED');
  });

  test('a receipt that never appears is checked a limited number of times', async () => {
    const userId = await insertUser('no-receipt');
    await registerDevice(userId);
    const notification = await notify(userId);
    const client = fakeClient({ getReceipts: async () => ({}) });
    const run = worker(client);

    await run.runOnce();
    await makeAllDue();
    await run.runOnce();
    expect((await deliveriesFor(notification.id))[0]).toMatchObject({ status: 'ticketed', receipt_attempt_count: 1 });

    await makeAllDue();
    await run.runOnce();
    expect((await deliveriesFor(notification.id))[0]).toMatchObject({
      status: 'failed',
      receipt_attempt_count: 2,
      last_error_code: 'RECEIPT_UNAVAILABLE',
    });
  });

  test('a notification read in the app before sending is not pushed', async () => {
    const userId = await insertUser('already-read');
    await registerDevice(userId);
    const notification = await notify(userId);
    await request(app).patch(`/api/v1/notifications/${notification.id}/read`).set(bearer(userId)).expect(200);

    const client = fakeClient();
    await worker(client).runOnce();

    expect(client.send).not.toHaveBeenCalled();
    expect((await deliveriesFor(notification.id))[0]).toMatchObject({ status: 'cancelled', last_error_code: 'NOTIFICATION_READ' });
  });

  test('two workers running together send each task exactly once', async () => {
    const userId = await insertUser('concurrent');
    for (let i = 0; i < 3; i += 1) await registerDevice(userId);
    for (let i = 0; i < 4; i += 1) await notify(userId);

    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const slowSend = async (messages) => {
      await gate;
      return okTickets(messages);
    };
    const clientA = fakeClient({ send: slowSend });
    const clientB = fakeClient({ send: slowSend });
    const config = { ...WORKER_CONFIG, batchSize: 7 };

    const runs = [worker(clientA, quietLogger(), config).runOnce(), worker(clientB, quietLogger(), config).runOnce()];
    await new Promise((resolve) => setTimeout(resolve, 300));
    release();
    await Promise.all(runs);

    const sent = [...clientA.send.mock.calls, ...clientB.send.mock.calls].flatMap(([messages]) =>
      messages.map((m) => `${m.data.notificationId}:${m.to}`),
    );
    expect(sent).toHaveLength(12);
    expect(new Set(sent).size).toBe(12);
    const statuses = await db.query(`SELECT status, COUNT(*)::int AS n FROM ${DELIVERIES} GROUP BY status`);
    expect(statuses.rows).toEqual([{ status: 'ticketed', n: 12 }]);
  });

  test('a task left by a crashed worker is picked up again after its lease expires', async () => {
    const userId = await insertUser('crashed');
    await registerDevice(userId);
    const notification = await notify(userId);
    await db.query(
      `UPDATE ${DELIVERIES}
       SET status = 'sending', claim_token = gen_random_uuid(), attempt_count = 1,
           lease_expires_at = NOW() - INTERVAL '1 second'
       WHERE notification_id = $1`,
      [notification.id],
    );

    const client = fakeClient();
    await worker(client).runOnce();

    expect(client.send).toHaveBeenCalledTimes(1);
    expect((await deliveriesFor(notification.id))[0]).toMatchObject({ status: 'ticketed', attempt_count: 2 });
  });

  test('a crashed final attempt is failed instead of staying stuck', async () => {
    const userId = await insertUser('crashed-final');
    await registerDevice(userId);
    const notification = await notify(userId);
    await db.query(
      `UPDATE ${DELIVERIES}
       SET status = 'sending', claim_token = gen_random_uuid(), attempt_count = $2,
           lease_expires_at = NOW() - INTERVAL '1 second'
       WHERE notification_id = $1`,
      [notification.id, WORKER_CONFIG.maxAttempts],
    );

    const client = fakeClient();
    await worker(client).runOnce();

    expect(client.send).not.toHaveBeenCalled();
    expect((await deliveriesFor(notification.id))[0]).toMatchObject({ status: 'failed', last_error_code: 'LEASE_EXPIRED' });
  });

  test('a late result from an expired claim changes nothing', async () => {
    const userId = await insertUser('late');
    await registerDevice(userId);
    const notification = await notify(userId);
    const [claimed] = await pushRepository.claimDueSends({ limit: 1, leaseMs: 60_000, maxAttempts: 3 });

    await db.query(`UPDATE ${DELIVERIES} SET lease_expires_at = NOW() - INTERVAL '1 second' WHERE id = $1`, [claimed.id]);
    const [reclaimed] = await pushRepository.claimDueSends({ limit: 1, leaseMs: 60_000, maxAttempts: 3 });
    expect(reclaimed.id).toBe(claimed.id);

    await expect(pushRepository.failDelivery(claimed.id, claimed.claimToken, 'LATE')).resolves.toBe(false);
    await expect(pushRepository.markTicketed(reclaimed.id, reclaimed.claimToken, 'ticket-1', 1, 1000)).resolves.toBe(true);
    expect((await deliveriesFor(notification.id))[0]).toMatchObject({ status: 'ticketed', ticket_id: 'ticket-1' });
  });

  test('stopping the worker releases in-flight tasks without using up an attempt', async () => {
    const userId = await insertUser('shutdown');
    await registerDevice(userId);
    const notification = await notify(userId);
    const client = fakeClient({
      send: (_messages, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(pushError('PUSH_CANCELLED', true)));
        }),
    });
    const run = worker(client);

    const running = run.runOnce();
    await new Promise((resolve) => setTimeout(resolve, 200));
    await run.stop();
    await running;

    expect((await deliveriesFor(notification.id))[0]).toMatchObject({ status: 'pending', attempt_count: 0 });
  });

  test('logs counts and codes only, never a push token', async () => {
    const userId = await insertUser('logging');
    const device = await registerDevice(userId);
    await notify(userId);
    const logger = quietLogger();
    const client = fakeClient({
      send: async () => {
        throw pushError('PUSH_SERVICE_UNAVAILABLE', true);
      },
    });

    await worker(client, logger).runOnce();
    const logged = JSON.stringify([logger.log.mock.calls, logger.error.mock.calls]);
    expect(logged).toContain('retry');
    expect(logged).not.toContain(device.pushToken);
    expect(logged).not.toContain('synthetic');
  });
});

describe('review regressions', () => {
  function receiptsReturning(error) {
    return async (ids) => Object.fromEntries(ids.map((id) => [id, { status: 'error', details: { error } }]));
  }

  test('a late DeviceNotRegistered receipt does not touch a device that moved to another account', async () => {
    const alice = await insertUser('alice-late-receipt');
    const bob = await insertUser('bob-late-receipt');
    const device = await registerDevice(alice);
    await notify(alice);
    const run = worker(fakeClient({ getReceipts: receiptsReturning('DeviceNotRegistered') }));
    await run.runOnce();

    const newToken = syntheticToken();
    await registerDevice(bob, { installationId: device.installationId, pushToken: newToken });
    const bobNotification = await notify(bob);
    await db.query(`UPDATE ${DELIVERIES} SET next_attempt_at = NOW() WHERE status = 'ticketed'`);
    // Only the receipt check runs here; Bob's task stays pending.
    await db.query(`UPDATE ${DELIVERIES} SET next_attempt_at = NOW() + INTERVAL '1 hour' WHERE notification_id = $1`, [
      bobNotification.id,
    ]);
    await run.runOnce();

    expect(await deviceRow(device.installationId)).toMatchObject({ disabled_at: null, push_token: newToken, user_id: bob });
    expect((await deliveriesFor(bobNotification.id))[0]).toMatchObject({ status: 'pending', last_error_code: null });
  });

  test('a DeviceNotRegistered result from an expired claim changes nothing', async () => {
    const userId = await insertUser('stale-claim');
    const device = await registerDevice(userId);
    const first = await notify(userId);
    await worker(fakeClient()).runOnce();
    await makeAllDue();

    const [oldClaim] = await pushRepository.claimDueReceipts({ limit: 1, leaseMs: 60_000, maxReceiptAttempts: 3 });
    await db.query(`UPDATE ${DELIVERIES} SET lease_expires_at = NOW() - INTERVAL '1 second' WHERE id = $1`, [oldClaim.id]);
    const [newClaim] = await pushRepository.claimDueReceipts({ limit: 1, leaseMs: 60_000, maxReceiptAttempts: 3 });
    expect(newClaim.id).toBe(oldClaim.id);
    const second = await notify(userId);

    const outcomes = await checkClaimedReceipts([oldClaim], {
      pushClient: fakeClient({ getReceipts: receiptsReturning('DeviceNotRegistered') }),
      config: WORKER_CONFIG,
    });

    expect(outcomes).toEqual(['stale']);
    expect((await deviceRow(device.installationId)).disabled_at).toBeNull();
    expect((await deliveriesFor(first.id))[0].status).toBe('checking_receipt');
    expect((await deliveriesFor(second.id))[0].status).toBe('pending');
  });

  test('a DeviceNotRegistered ticket after the token was updated keeps the device and its new tasks', async () => {
    const userId = await insertUser('updated-token');
    const device = await registerDevice(userId);
    await notify(userId);
    const newToken = syntheticToken();
    let laterNotification;
    const client = fakeClient({
      send: async (messages) => {
        await registerDevice(userId, { installationId: device.installationId, pushToken: newToken });
        laterNotification = await notify(userId);
        return messages.map(() => ({ status: 'error', details: { error: 'DeviceNotRegistered' } }));
      },
    });

    await worker(client, quietLogger(), { ...WORKER_CONFIG, batchSize: 1 }).runOnce();

    expect(await deviceRow(device.installationId)).toMatchObject({ disabled_at: null, push_token: newToken });
    expect((await deliveriesFor(laterNotification.id))[0].status).toBe('pending');
  });

  test('a resend after a rate-limited receipt gets fresh receipt checks', async () => {
    const userId = await insertUser('rate-limited-receipt');
    await registerDevice(userId);
    const notification = await notify(userId);
    const receiptAnswers = [{}, 'MessageRateExceeded', 'ok'];
    const client = fakeClient({
      getReceipts: async (ids) => {
        const answer = receiptAnswers.shift();
        if (answer === 'ok') return Object.fromEntries(ids.map((id) => [id, { status: 'ok' }]));
        if (typeof answer === 'string') return receiptsReturning(answer)(ids);
        return answer;
      },
    });
    const run = worker(client);

    await run.runOnce();
    await makeAllDue();
    await run.runOnce();
    await makeAllDue();
    await run.runOnce();
    let [row] = await deliveriesFor(notification.id);
    expect(row).toMatchObject({ status: 'pending', receipt_attempt_count: 2, last_error_code: 'MessageRateExceeded' });

    await makeAllDue();
    await run.runOnce();
    [row] = await deliveriesFor(notification.id);
    expect(row).toMatchObject({ status: 'ticketed', attempt_count: 2, receipt_attempt_count: 0 });

    await makeAllDue();
    await run.runOnce();
    [row] = await deliveriesFor(notification.id);
    expect(row.status).toBe('delivered');
  });
});
