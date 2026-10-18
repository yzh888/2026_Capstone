const crypto = require('node:crypto');
const { dropTestSchema, installTestSchema, testSchema } = require('./helpers/test-schema');

// The real module stays disabled; each test builds its own runtime with a mock model.
process.env.AI_V3_ENABLED = 'false';

const express = require('express');
const request = require('supertest');
const { Client } = require('pg');
const { closePool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');
const { createAiV3Runtime } = require('../src/ai-v3');
const { getAiV3RuntimeConfig } = require('../src/ai-v3/config/env');
const { createRouter } = require('../src/ai-v3/http/routes');
const { createConversationService } = require('../src/ai-v3/services/conversation.service');
const { createTokenPair } = require('../src/services/token.service');

jest.setTimeout(60_000);

const S = `"${testSchema}"`;
const settings = {
  AI_V3_ENABLED: 'true',
  AI_V3_MODEL: 'gpt-6-luna',
  AI_V3_REFERENCE_SECRET: 'cd'.repeat(32),
  AI_V3_API_KEY: 'test-key-never-sent',
};
const askForService = {
  status: 'clarification',
  clarification: { missing_fields: ['category_ids'], question: 'What type of local service do you need?', options: [] },
};

let db;
let publicTableBefore;
let customer;
let otherCustomer;
let provider;
let kadikoy;
let customerHome;
let otherHome;
let sequence = 0;

function adminDatabaseConfig() {
  const config = { ...getDatabaseConfig() };
  delete config.options;
  return config;
}

async function insertUser(name, role, status = 'active') {
  sequence += 1;
  const user = await db.query(
    `INSERT INTO ${S}.users (email, display_name, account_status) VALUES ($1, $2, $3) RETURNING id`,
    [`${name.toLowerCase().replace(' ', '.')}.${sequence}@example.test`, name, status],
  );
  await db.query(
    `INSERT INTO ${S}.user_roles (user_id, role_id) SELECT $1, id FROM ${S}.roles WHERE code = $2`,
    [user.rows[0].id, role],
  );
  return { id: user.rows[0].id, role };
}

async function insertLocation(district, owner = null) {
  const result = await db.query(
    `INSERT INTO ${S}.locations (country_code, city, district, address, latitude, longitude, visibility, owner_user_id)
     VALUES ('TR', 'Istanbul', $1, $2, 40.990000, 29.030000, $3, $4) RETURNING id`,
    [district, owner ? '12 Example Street' : null, owner ? 'private' : 'public', owner],
  );
  return result.rows[0].id;
}

function authHeader(user) {
  const { accessToken } = createTokenPair({ id: user.id, roles: [user.role] }).response;
  return { Authorization: `Bearer ${accessToken}` };
}

function textOutput(decision) {
  return {
    status: 'completed',
    output: [{ type: 'message', role: 'assistant', status: 'completed',
      content: [{ type: 'output_text', text: JSON.stringify(decision) }] }],
    usage: { input_tokens: 20, output_tokens: 10 },
  };
}

function toolCall(name, args) {
  return {
    status: 'completed',
    output: [{ type: 'function_call', call_id: `call_${crypto.randomUUID()}`, name, status: 'completed',
      arguments: JSON.stringify(args) }],
    usage: { input_tokens: 20, output_tokens: 10 },
  };
}

// A scripted model: each step is a response object or a function of the request.
function mockModel(steps) {
  const calls = [];
  return {
    calls,
    async createResponse(input) {
      calls.push(input);
      const step = steps[Math.min(calls.length - 1, steps.length - 1)];
      return typeof step === 'function' ? step(input) : structuredClone(step);
    },
  };
}

async function buildApp(model, extra = {}) {
  const config = getAiV3RuntimeConfig({ ...settings, ...extra });
  const runtime = createAiV3Runtime(config, { responsesClient: model, logger: () => {} });
  const service = createConversationService({ config, runtime });
  await service.initialize();
  const app = express();
  app.use(express.json());
  app.use('/api/v1/ai-v3', createRouter(service));
  return { app, service };
}

async function startConversation(app, user = customer) {
  const response = await request(app)
    .post('/api/v1/ai-v3/conversations')
    .set(authHeader(user))
    .send({ client_request_id: crypto.randomUUID(), locale: 'en', timezone: 'Europe/Istanbul' });
  expect(response.status).toBe(201);
  return response.body.data;
}

function sendMessage(app, conversation, body, user = customer) {
  return request(app)
    .post(`/api/v1/ai-v3/conversations/${conversation.id}/messages`)
    .set(authHeader(user))
    .send({ client_request_id: crypto.randomUUID(), expected_revision: conversation.state_revision, ...body });
}

async function turnRow(turnId) {
  return (await db.query(`SELECT * FROM ${S}.ai_messages WHERE id = $1`, [turnId])).rows[0];
}

async function waitFor(check) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('Condition was not reached.');
}

async function publicTableState() {
  const exists = (await db.query("SELECT to_regclass('public.ai_conversations') AS name")).rows[0].name;
  if (!exists) return { exists: false };
  const count = await db.query('SELECT COUNT(*)::int AS count, MAX(updated_at) AS latest FROM public.ai_conversations');
  return { exists: true, ...count.rows[0] };
}

beforeAll(async () => {
  await installTestSchema();
  db = new Client(adminDatabaseConfig());
  await db.connect();
  publicTableBefore = await publicTableState();

  customer = await insertUser('Emma Chen', 'customer');
  otherCustomer = await insertUser('James Wilson', 'customer');
  provider = await insertUser('Ali Yilmaz', 'provider');
  kadikoy = await insertLocation('Kadikoy');
  customerHome = await insertLocation('Kadikoy', customer.id);
  otherHome = await insertLocation('Kadikoy', otherCustomer.id);
});

afterAll(async () => {
  await closePool();
  if (db) await db.end();
  await dropTestSchema();
});

describe('AI V3 migration 019', () => {
  test('creates the three tables in the temporary schema without touching public', async () => {
    const tables = await db.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = $1 AND table_name IN ('ai_conversations', 'ai_messages', 'ai_tool_events')
       ORDER BY table_name`,
      [testSchema],
    );
    expect(tables.rows.map((row) => row.table_name)).toEqual(['ai_conversations', 'ai_messages', 'ai_tool_events']);
    expect(await publicTableState()).toEqual(publicTableBefore);
  });

  test('rejects an assistant reply without a user turn', async () => {
    const conversation = await db.query(
      `INSERT INTO ${S}.ai_conversations (user_id, creation_request_id, creation_request_hash)
       VALUES ($1, $2, $3) RETURNING id`,
      [customer.id, crypto.randomUUID(), 'a'.repeat(64)],
    );
    await expect(db.query(
      `INSERT INTO ${S}.ai_messages (conversation_id, sequence_no, role, structured_content, finished_at)
       VALUES ($1, 1, 'assistant', '{}', NOW())`,
      [conversation.rows[0].id],
    )).rejects.toMatchObject({ code: '23514' });
    await db.query(`DELETE FROM ${S}.ai_conversations WHERE id = $1`, [conversation.rows[0].id]);
  });
});

describe('access control', () => {
  let app;
  let conversation;

  beforeAll(async () => {
    ({ app } = await buildApp(mockModel([textOutput(askForService)])));
    conversation = await startConversation(app);
  });

  test('requires a login and a customer account', async () => {
    const anonymous = await request(app).get(`/api/v1/ai-v3/conversations/${conversation.id}`);
    expect(anonymous.status).toBe(401);

    const asProvider = await request(app)
      .get(`/api/v1/ai-v3/conversations/${conversation.id}`)
      .set(authHeader(provider));
    expect(asProvider.status).toBe(403);
  });

  test('hides a conversation from another customer', async () => {
    const read = await request(app)
      .get(`/api/v1/ai-v3/conversations/${conversation.id}`)
      .set(authHeader(otherCustomer));
    expect(read.status).toBe(404);
    expect(read.body.error.code).toBe('AI_CONVERSATION_NOT_FOUND');

    const send = await sendMessage(app, conversation, { text: 'I need a plumber.' }, otherCustomer);
    expect(send.status).toBe(404);

    const remove = await request(app)
      .delete(`/api/v1/ai-v3/conversations/${conversation.id}`)
      .set(authHeader(otherCustomer));
    expect(remove.status).toBe(404);
  });

  test('rejects a suspended customer', async () => {
    const suspended = await insertUser('Grace Park', 'customer', 'suspended');
    const response = await request(app)
      .post('/api/v1/ai-v3/conversations')
      .set(authHeader(suspended))
      .send({ client_request_id: crypto.randomUUID() });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('ACCOUNT_NOT_AVAILABLE');
  });

  test('returns the same conversation for a repeated create request', async () => {
    const body = { client_request_id: crypto.randomUUID(), locale: 'en' };
    const first = await request(app).post('/api/v1/ai-v3/conversations').set(authHeader(customer)).send(body);
    const second = await request(app).post('/api/v1/ai-v3/conversations').set(authHeader(customer)).send(body);
    expect(second.status).toBe(201);
    expect(second.body.data.id).toBe(first.body.data.id);

    const changed = await request(app)
      .post('/api/v1/ai-v3/conversations')
      .set(authHeader(customer))
      .send({ ...body, locale: 'tr' });
    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });
});

describe('saving a turn', () => {
  test('stores the user message, tool event and assistant reply', async () => {
    const model = mockModel([
      toolCall('resolve_location', { country_code: 'TR', city: 'Istanbul', district: 'Kadikoy', limit: 5 }),
      textOutput(askForService),
    ]);
    const { app } = await buildApp(model);
    const conversation = await startConversation(app);

    const response = await sendMessage(app, conversation, { text: "I'm in Kadikoy and need some help." });
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ status: 'completed', error_code: null });
    expect(response.body.data.response).toMatchObject({ status: 'clarification' });
    expect(model.calls).toHaveLength(2);

    const events = await db.query(
      `SELECT tool_name, status, result FROM ${S}.ai_tool_events WHERE conversation_id = $1`,
      [conversation.id],
    );
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0]).toMatchObject({ tool_name: 'resolve_location', status: 'completed' });

    // Location privacy after migration 018: only the public area is found.
    const matches = events.rows[0].result.data.matches.map((match) => match.location_id);
    expect(matches).toEqual([kadikoy]);
    const modelInput = JSON.stringify(model.calls[1].input);
    expect(modelInput).not.toContain(customerHome);
    expect(modelInput).not.toContain(otherHome);
    expect(modelInput).not.toContain('12 Example Street');

    const saved = await request(app)
      .get(`/api/v1/ai-v3/conversations/${conversation.id}`)
      .set(authHeader(customer));
    expect(saved.status).toBe(200);
    expect(saved.body.data.messages.map((message) => message.role)).toEqual(['user', 'assistant']);
    expect(saved.body.data.messages[0]).toMatchObject({ status: 'completed', text: "I'm in Kadikoy and need some help." });
    expect(JSON.stringify(saved.body.data)).not.toContain('"result"');
  });

  test('replays a repeated request without calling the model again', async () => {
    const model = mockModel([textOutput(askForService)]);
    const { app } = await buildApp(model);
    const conversation = await startConversation(app);
    const body = { client_request_id: crypto.randomUUID(), expected_revision: 0, text: 'Can you help me?' };

    const first = await request(app)
      .post(`/api/v1/ai-v3/conversations/${conversation.id}/messages`)
      .set(authHeader(customer)).send(body);
    const second = await request(app)
      .post(`/api/v1/ai-v3/conversations/${conversation.id}/messages`)
      .set(authHeader(customer)).send(body);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.data).toEqual(first.body.data);
    expect(model.calls).toHaveLength(1);

    const changed = await request(app)
      .post(`/api/v1/ai-v3/conversations/${conversation.id}/messages`)
      .set(authHeader(customer)).send({ ...body, text: 'Something else.' });
    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  test('accepts only one of two identical requests sent together', async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const model = mockModel([async () => { await gate; return textOutput(askForService); }]);
    const { app } = await buildApp(model);
    const conversation = await startConversation(app);
    const body = { client_request_id: crypto.randomUUID(), expected_revision: 0, text: 'Is anyone available?' };
    const send = () => request(app)
      .post(`/api/v1/ai-v3/conversations/${conversation.id}/messages`)
      .set(authHeader(customer)).send(body);

    // .then() starts the Supertest request; it does not run until then.
    const first = send().then((response) => response);
    try {
      await waitFor(() => model.calls.length === 1);
      const second = await send();
      expect(second.status).toBe(202);
      expect(second.body.data.status).toBe('processing');
    } finally {
      release();
      await first.catch(() => {});
    }
    expect((await first).status).toBe(200);
    expect(model.calls).toHaveLength(1);
    const turns = await db.query(
      `SELECT COUNT(*)::int AS count FROM ${S}.ai_messages WHERE conversation_id = $1 AND role = 'user'`,
      [conversation.id],
    );
    expect(turns.rows[0].count).toBe(1);
  });

  test('rejects a stale expected revision', async () => {
    const { app } = await buildApp(mockModel([textOutput(askForService)]));
    const conversation = await startConversation(app);
    const response = await sendMessage(app, { ...conversation, state_revision: 3 }, { text: 'Hello there.' });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('STATE_CONFLICT');
  });

  test('deletes a finished conversation with its messages', async () => {
    const { app } = await buildApp(mockModel([textOutput(askForService)]));
    const conversation = await startConversation(app);
    await sendMessage(app, conversation, { text: 'Hello there.' });

    const response = await request(app)
      .delete(`/api/v1/ai-v3/conversations/${conversation.id}`)
      .set(authHeader(customer));
    expect(response.status).toBe(204);
    const left = await db.query(`SELECT COUNT(*)::int AS count FROM ${S}.ai_messages WHERE conversation_id = $1`, [conversation.id]);
    expect(left.rows[0].count).toBe(0);
  });
});

describe('failed turns', () => {
  test('records a model failure without changing the saved task', async () => {
    const model = mockModel([() => { throw new Error('model service unavailable'); }, textOutput(askForService)]);
    const { app } = await buildApp(model);
    const conversation = await startConversation(app);

    const failed = await sendMessage(app, conversation, { text: 'I need a cleaner.' });
    expect(failed.status).toBe(503);
    expect(failed.body.error.code).toBe('AI_V3_UNAVAILABLE');
    expect(failed.body.error.details).toEqual({ conversation_id: conversation.id, turn_id: expect.any(String) });
    expect(JSON.stringify(failed.body)).not.toContain('model service unavailable');

    const row = await turnRow(failed.body.error.details.turn_id);
    expect(row).toMatchObject({ processing_status: 'failed', error_code: 'AI_V3_UNAVAILABLE' });

    const retry = await sendMessage(app, conversation, { text: 'I need a cleaner.' });
    expect(retry.status).toBe(200);
  });

  test('stops a turn at the configured deadline', async () => {
    const model = mockModel([({ signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')));
    })]);
    const { app } = await buildApp(model, { AI_V3_TIMEOUT_MS: '1000' });
    const conversation = await startConversation(app);

    const response = await sendMessage(app, conversation, { text: 'Please find someone now.' });
    expect(response.status).toBe(504);
    expect(response.body.error.code).toBe('AI_V3_TIMEOUT');
    const row = await turnRow(response.body.error.details.turn_id);
    expect(row).toMatchObject({ processing_status: 'failed', error_code: 'AI_V3_TIMEOUT' });
  });

  test('startup recovery interrupts a turn left in processing', async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const model = mockModel([async () => { await gate; return textOutput(askForService); }]);
    const { app } = await buildApp(model);
    const conversation = await startConversation(app);

    const pending = sendMessage(app, conversation, { text: 'Hello, are you there?' }).then((response) => response);
    try {
      await waitFor(() => model.calls.length === 1);

      // A restarted process runs initialise before taking traffic.
      const restarted = createConversationService({ config: getAiV3RuntimeConfig(settings), runtime: null });
      const result = await restarted.initialize();
      expect(result.ready).toBe(true);
      expect(result.interruptedTurns).toBeGreaterThanOrEqual(1);
    } finally {
      release();
      await pending.catch(() => {});
    }
    const response = await pending;
    expect(response.status).toBe(504);
    const row = await turnRow(response.body.error.details.turn_id);
    expect(row).toMatchObject({ processing_status: 'interrupted', error_code: 'AI_V3_INTERRUPTED' });
    const replies = await db.query(
      `SELECT COUNT(*)::int AS count FROM ${S}.ai_messages WHERE conversation_id = $1 AND role = 'assistant'`,
      [conversation.id],
    );
    expect(replies.rows[0].count).toBe(0);
  });
});

describe('form location after migration 018', () => {
  test('uses the customer\'s own private location', async () => {
    const model = mockModel([textOutput(askForService)]);
    const { app } = await buildApp(model);
    const conversation = await startConversation(app);

    const response = await sendMessage(app, conversation, {
      text: 'I need help at home.',
      context: { location: { location_id: customerHome, precision: 'area_centre' } },
    });
    expect(response.status).toBe(200);
    const context = JSON.parse(model.calls[0].input[0].content).server_context;
    expect(context.current_user.trusted_input_context.reference).toMatchObject({
      selection: 'current_form', city: 'Istanbul', district: 'Kadikoy',
    });
  });

  test('accepts a public location', async () => {
    const model = mockModel([textOutput(askForService)]);
    const { app } = await buildApp(model);
    const conversation = await startConversation(app);
    const response = await sendMessage(app, conversation, {
      text: 'I need help in Kadikoy.',
      context: { location: { location_id: kadikoy, precision: 'area_centre' } },
    });
    expect(response.status).toBe(200);
  });

  test('refuses another customer\'s private location before calling the model', async () => {
    const model = mockModel([textOutput(askForService)]);
    const { app } = await buildApp(model);
    const conversation = await startConversation(app);

    const response = await sendMessage(app, conversation, {
      text: 'I need help at this address.',
      context: { location: { location_id: otherHome, precision: 'area_centre' } },
    });
    expect(response.status).toBe(503);
    expect(model.calls).toHaveLength(0);
    const row = await turnRow(response.body.error.details.turn_id);
    expect(row.processing_status).toBe('failed');
  });
});
