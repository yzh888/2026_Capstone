const request = require('supertest');

const { dropTestSchema, installTestSchema } = require('./helpers/test-schema');

const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');

jest.setTimeout(60_000);

let db;
const actors = {};

// The customer's conversations with providerOne, in creation order.
const own = [];
// A conversation between the other customer and providerOne.
let othersConversation;

function authorization(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

async function registerActor(key, name) {
  const password = `${name.replace(/\s+/g, '-')}-Password-42`;
  const response = await request(app).post('/api/v1/auth/register').send({
    name,
    email: `${key.toLowerCase()}@conversation-sort.test`,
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

async function createConversation(actor, providerId) {
  const response = await request(app)
    .post('/api/v1/conversations')
    .set(authorization(actor))
    .send({ providerId });
  expect(response.status).toBe(201);
  return response.body.conversation;
}

async function sendMessage(actor, conversationId, body) {
  const response = await request(app)
    .post(`/api/v1/conversations/${conversationId}/messages`)
    .set(authorization(actor))
    .send({ body });
  expect(response.status).toBe(201);
}

async function listConversations(actor, query = '') {
  const response = await request(app)
    .get(`/api/v1/conversations${query}`)
    .set(authorization(actor));
  expect(response.status).toBe(200);
  return response.body;
}

function idsOf(body) {
  return body.conversations.map((conversation) => conversation.id);
}

// PostgreSQL compares UUIDs by their bytes, which matches comparing the
// lowercase text form character by character.
function byId(left, right) {
  return left.id < right.id ? -1 : 1;
}

async function setCreatedAt(conversationId, createdAt) {
  await db.query('UPDATE conversations SET created_at = $2 WHERE id = $1', [conversationId, createdAt]);
}

beforeAll(async () => {
  await installTestSchema();
  db = new Client(getDatabaseConfig());
  await db.connect();

  await registerActor('customer', 'Sorting Customer');
  await registerActor('otherCustomer', 'Other Customer');
  await registerActor('providerOne', 'First Provider');
  await registerActor('providerTwo', 'Second Provider');
  await makeProvider('providerOne', 'First Plumbing');
  await makeProvider('providerTwo', 'Second Plumbing');

  for (let index = 0; index < 5; index += 1) {
    own.push(await createConversation(actors.customer, actors.providerOne.provider.id));
  }
  othersConversation = await createConversation(actors.otherCustomer, actors.providerOne.provider.id);
});

afterAll(async () => {
  await closePool();
  if (db) await db.end();
  await dropTestSchema();
});

describe('GET /conversations ordering', () => {
  test('omitting sort keeps the recent ordering: updated_at DESC, then id DESC', async () => {
    // Each message updates updated_at, so the most recently written
    // conversation comes first; untouched ones keep their creation time.
    await sendMessage(actors.customer, own[2].id, 'third');
    await sendMessage(actors.customer, own[0].id, 'first');
    await sendMessage(actors.customer, own[3].id, 'fourth');
    const expected = [own[3].id, own[0].id, own[2].id, own[4].id, own[1].id];

    const body = await listConversations(actors.customer);
    expect(idsOf(body)).toEqual(expected);
    expect(body.pagination).toEqual({ page: 1, limit: 20, total: 5, totalPages: 1 });
    expect(Object.keys(body.conversations[0]).sort()).toEqual([
      'bookingId',
      'createdAt',
      'customerDisplayName',
      'customerId',
      'id',
      'providerId',
      'serviceRequestId',
      'updatedAt',
    ]);
  });

  test('sort=recent returns the same ordering as the default', async () => {
    const withDefault = await listConversations(actors.customer);
    const withRecent = await listConversations(actors.customer, '?sort=recent');
    expect(idsOf(withRecent)).toEqual(idsOf(withDefault));
    expect(withRecent.pagination).toEqual(withDefault.pagination);
  });

  test('sort=created orders by created_at ASC and breaks ties by id ASC', async () => {
    const base = Date.parse('2026-01-01T00:00:00Z');
    const second = new Date(base + 1000);
    const third = new Date(base + 2000);
    const shared = new Date(base + 3000);
    const last = new Date(base + 4000);
    await setCreatedAt(own[0].id, second);
    await setCreatedAt(own[2].id, third);
    await setCreatedAt(own[1].id, shared);
    await setCreatedAt(own[3].id, shared);
    await setCreatedAt(own[4].id, last);
    const tied = [own[1], own[3]].sort(byId).map((conversation) => conversation.id);
    const expected = [own[0].id, own[2].id, ...tied, own[4].id];

    const body = await listConversations(actors.customer, '?sort=created');
    expect(idsOf(body)).toEqual(expected);
    expect(body.pagination).toEqual({ page: 1, limit: 20, total: 5, totalPages: 1 });

    const listed = new Map(body.conversations.map((conversation) => [conversation.id, conversation]));
    expect(listed.get(tied[0]).createdAt).toBe(listed.get(tied[1]).createdAt);
  });

  test('successive pages with sort=created find every conversation when updated_at changes between requests', async () => {
    const complete = idsOf(await listConversations(actors.customer, '?sort=created&limit=100'));
    expect(complete).toHaveLength(5);

    const pageOne = await listConversations(actors.customer, '?sort=created&limit=2&page=1');
    expect(pageOne.pagination.totalPages).toBe(3);

    // Messages move these conversations to the top of the recent ordering
    // while the client is still between pages.
    await sendMessage(actors.customer, complete[4], 'moves the last conversation');
    await sendMessage(actors.customer, complete[2], 'moves a middle conversation');

    const pageTwo = await listConversations(actors.customer, '?sort=created&limit=2&page=2');
    const pageThree = await listConversations(actors.customer, '?sort=created&limit=2&page=3');

    expect(idsOf(pageOne)).toEqual(complete.slice(0, 2));
    expect(idsOf(pageTwo)).toEqual(complete.slice(2, 4));
    expect(idsOf(pageThree)).toEqual(complete.slice(4));
    const seen = [...idsOf(pageOne), ...idsOf(pageTwo), ...idsOf(pageThree)];
    expect(new Set(seen).size).toBe(5);
    expect([...seen].sort()).toEqual([...complete].sort());
  });

  test('rejects unsupported sort values', async () => {
    for (const value of ['oldest', 'CREATED', '']) {
      const response = await request(app)
        .get(`/api/v1/conversations?sort=${value}`)
        .set(authorization(actors.customer));
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(response.body.error.details).toEqual([
        expect.objectContaining({ field: 'sort' }),
      ]);
    }
  });

  test('sort does not change which conversations a user can see', async () => {
    const customerCreated = await listConversations(actors.customer, '?sort=created');
    expect(customerCreated.pagination.total).toBe(5);
    expect(idsOf(customerCreated)).not.toContain(othersConversation.id);

    const otherCustomer = await listConversations(actors.otherCustomer, '?sort=created');
    expect(idsOf(otherCustomer)).toEqual([othersConversation.id]);

    // The provider sees both customers' conversations; the other customer's
    // conversation kept its real creation time, which is the latest.
    const providerOne = await listConversations(actors.providerOne, '?sort=created');
    expect(providerOne.pagination.total).toBe(6);
    expect(idsOf(providerOne)).toEqual([
      ...idsOf(customerCreated),
      othersConversation.id,
    ]);

    for (const query of ['?sort=created', '?sort=recent', '']) {
      const providerTwo = await listConversations(actors.providerTwo, query);
      expect(providerTwo.conversations).toEqual([]);
      expect(providerTwo.pagination.total).toBe(0);
    }
  });
});
