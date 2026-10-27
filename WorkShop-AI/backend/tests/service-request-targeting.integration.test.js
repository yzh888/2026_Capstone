const crypto = require('node:crypto');
const request = require('supertest');

const { dropTestSchema, installTestSchema } = require('./helpers/test-schema');

const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');

jest.setTimeout(60_000);

let db;
let category;
let location;

const actors = {};
let recipientService;
let inactiveService;
let suspendedProviderId;

function authorization(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

async function registerActor(key, name) {
  const password = `${name.replace(/\s+/g, '-')}-Password-42`;
  const response = await request(app).post('/api/v1/auth/register').send({
    name,
    email: `${key.toLowerCase()}@targeting.test`,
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

function baseRequestBody(overrides = {}) {
  return {
    rawQuery: 'Kitchen tap is leaking badly.',
    description: 'Water pooling under the sink.',
    categoryId: category.id,
    locationId: location.id,
    providerId: actors.recipient.provider.id,
    serviceId: recipientService.id,
    currency: 'AUD',
    urgency: 'normal',
    ...overrides,
  };
}

async function createTargetedRequest(actorKey = 'customer', overrides = {}) {
  const response = await request(app)
    .post('/api/v1/service-requests')
    .set(authorization(actors[actorKey]))
    .send(baseRequestBody(overrides));
  return response;
}

async function createQuoteFor(
  serviceRequestId,
  actorKey = 'recipient',
  overrides = {},
) {
  const response = await request(app)
    .post(
      `/api/v1/service-requests/${serviceRequestId}/quotes`,
    )
    .set(authorization(actors[actorKey]))
    .send({
      amountMinor: 12500,
      message: 'Quote decision notification test.',
      ...overrides,
    });

  expect(response.status).toBe(201);

  return response.body.quote;
}

async function findQuoteNotifications(
  userId,
  type,
  quoteId,
) {
  return db.query(
    `
      SELECT *
      FROM notifications
      WHERE user_id = $1
        AND type = $2
        AND metadata ->> 'quoteId' = $3
      ORDER BY created_at DESC
    `,
    [
      userId,
      type,
      quoteId,
    ],
  );
}

// A pre-Week-7 row: created directly with provider_id NULL, the way every
// request looked before targeting existed.
async function insertLegacyRequest() {
  const result = await db.query(
    `
      INSERT INTO service_requests (customer_id, category_id, location_id, raw_query, status)
      VALUES ($1, $2, $3, 'Legacy public request', 'open')
      RETURNING id
    `,
    [actors.customer.user.id, category.id, location.id],
  );
  return result.rows[0].id;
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

  await registerActor('customer', 'Targeting Customer');
  await registerActor('otherCustomer', 'Other Customer');
  await registerActor('recipient', 'Recipient Provider');
  await registerActor('outsider', 'Outsider Provider');
  await registerActor('dual', 'Dual Role Account');
  await registerActor('suspended', 'Suspended Provider');
  await registerActor('admin', 'Targeting Admin');

  await makeProvider('recipient', 'Recipient Plumbing');
  await makeProvider('outsider', 'Outsider Plumbing');
  await makeProvider('dual', 'Dual Role Plumbing');
  await makeProvider('suspended', 'Suspended Plumbing');

  await db.query(`UPDATE providers SET verification_status = 'suspended' WHERE id = $1`, [
    actors.suspended.provider.id,
  ]);
  suspendedProviderId = actors.suspended.provider.id;

  const created = await request(app)
    .post('/api/v1/services')
    .set(authorization(actors.recipient))
    .send({
      categoryId: category.id,
      title: 'Emergency tap repair',
      description: 'Same-day leak repair.',
      priceMinor: 12000,
      currency: 'AUD',
      status: 'active',
    });
  expect(created.status).toBe(201);
  recipientService = created.body.service;

  const second = await request(app)
    .post('/api/v1/services')
    .set(authorization(actors.recipient))
    .send({
      categoryId: category.id,
      title: 'Retired drain service',
      description: 'No longer offered.',
      priceMinor: 9000,
      currency: 'AUD',
    });
  expect(second.status).toBe(201);
  inactiveService = second.body.service;
  await db.query(`UPDATE services SET status = 'inactive' WHERE id = $1`, [inactiveService.id]);

  const adminRole = await db.query(`SELECT id FROM roles WHERE code = 'admin'`);
  await db.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [
    actors.admin.user.id,
    adminRole.rows[0].id,
  ]);
  const adminLogin = await request(app).post('/api/v1/auth/login').send({
    email: actors.admin.user.email,
    password: actors.admin.password,
  });
  expect(adminLogin.status).toBe(200);
  actors.admin.accessToken = adminLogin.body.tokens.accessToken;
});

afterAll(async () => {
  await closePool();
  if (db) await db.end();
  await dropTestSchema();
});

describe('targeted service request creation', () => {
  test('a customer creates a request addressed to the selected provider and service', async () => {
    const response = await createTargetedRequest();

    expect(response.status).toBe(201);
    expect(response.body.serviceRequest).toMatchObject({
      providerId: actors.recipient.provider.id,
      serviceId: recipientService.id,
      customerId: actors.customer.user.id,
      status: 'open',
    });
  });

  test('the selected provider receives one new request notification', async () => {
    const submissionId = crypto.randomUUID();
    const body = baseRequestBody({ submissionId });
    const first = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(body);
    expect(first.status).toBe(201);
    const replay = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(body);
    expect(replay.status).toBe(200);

    const requestId = first.body.serviceRequest.id;
    const notifications = await db.query(
      `
        SELECT user_id, title, body, metadata, dedupe_key
        FROM notifications
        WHERE type = 'service_request_received'
          AND metadata ->> 'requestId' = $1
      `,
      [requestId],
    );
    expect(notifications.rows).toEqual([
      {
        user_id: actors.recipient.user.id,
        title: 'New service request',
        body: 'A customer sent you a new service request.',
        metadata: { requestId, providerId: actors.recipient.provider.id },
        dedupe_key: `service_request_received:${requestId}`,
      },
    ]);
  });

  test('a rejected request does not create a notification', async () => {
    const before = await db.query(
      "SELECT COUNT(*)::int AS count FROM notifications WHERE type = 'service_request_received'",
    );
    const response = await createTargetedRequest('customer', { serviceId: inactiveService.id });
    expect(response.status).toBe(400);
    const after = await db.query(
      "SELECT COUNT(*)::int AS count FROM notifications WHERE type = 'service_request_received'",
    );
    expect(after.rows[0].count).toBe(before.rows[0].count);
  });

  test('providerId is required', async () => {
    const body = baseRequestBody();
    delete body.providerId;
    delete body.serviceId;

    const response = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('serviceId is optional', async () => {
    const body = baseRequestBody();
    delete body.serviceId;

    const response = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(body);

    expect(response.status).toBe(201);
    expect(response.body.serviceRequest.serviceId).toBeNull();
  });

  test('an unknown provider is rejected', async () => {
    const response = await createTargetedRequest('customer', {
      providerId: crypto.randomUUID(),
      serviceId: undefined,
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_PROVIDER');
  });

  test('a verification-suspended provider cannot be targeted', async () => {
    const response = await createTargetedRequest('customer', {
      providerId: suspendedProviderId,
      serviceId: undefined,
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_PROVIDER');
  });

  test('a service owned by a different provider is rejected', async () => {
    const response = await createTargetedRequest('customer', {
      providerId: actors.outsider.provider.id,
      serviceId: recipientService.id,
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_SERVICE');
  });

  test('an inactive service is rejected', async () => {
    const response = await createTargetedRequest('customer', { serviceId: inactiveService.id });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_SERVICE');
  });

  test('the target cannot be changed after creation', async () => {
    const created = await createTargetedRequest();
    expect(created.status).toBe(201);

    const response = await request(app)
      .patch(`/api/v1/service-requests/${created.body.serviceRequest.id}`)
      .set(authorization(actors.customer))
      .send({ providerId: actors.outsider.provider.id });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('targeted service request authorization', () => {
  let targeted;

  beforeAll(async () => {
    const created = await createTargetedRequest();
    expect(created.status).toBe(201);
    targeted = created.body.serviceRequest;
  });

  test('the owning customer reads their own request', async () => {
    const response = await request(app)
      .get(`/api/v1/service-requests/${targeted.id}`)
      .set(authorization(actors.customer));

    expect(response.status).toBe(200);
    expect(response.body.serviceRequest.customerId).toBe(actors.customer.user.id);
  });

  test('the targeted provider reads it without the customer identity', async () => {
    const response = await request(app)
      .get(`/api/v1/service-requests/${targeted.id}`)
      .set(authorization(actors.recipient));

    expect(response.status).toBe(200);
    expect(response.body.serviceRequest.id).toBe(targeted.id);
    expect(response.body.serviceRequest).not.toHaveProperty('customerId');
  });

  test('an unrelated provider is told the request does not exist', async () => {
    const response = await request(app)
      .get(`/api/v1/service-requests/${targeted.id}`)
      .set(authorization(actors.outsider));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('SERVICE_REQUEST_NOT_FOUND');
  });

  test('an unrelated customer is forbidden', async () => {
    const response = await request(app)
      .get(`/api/v1/service-requests/${targeted.id}`)
      .set(authorization(actors.otherCustomer));

    expect(response.status).toBe(403);
  });

  test('an admin keeps read access', async () => {
    const response = await request(app)
      .get(`/api/v1/service-requests/${targeted.id}`)
      .set(authorization(actors.admin));

    expect(response.status).toBe(200);
    expect(response.body.serviceRequest.customerId).toBe(actors.customer.user.id);
  });

  test('an unrelated provider does not see the request in their list', async () => {
    const response = await request(app)
      .get('/api/v1/service-requests?limit=100')
      .set(authorization(actors.outsider));

    expect(response.status).toBe(200);
    expect(response.body.serviceRequests.map((item) => item.id)).not.toContain(targeted.id);
  });

  test('the targeted provider sees it in their list', async () => {
    const response = await request(app)
      .get('/api/v1/service-requests?limit=100')
      .set(authorization(actors.recipient));

    expect(response.status).toBe(200);
    expect(response.body.serviceRequests.map((item) => item.id)).toContain(targeted.id);
    expect(response.body.serviceRequests.every((item) => !('customerId' in item))).toBe(true);
  });

  test('a dual-role account sees its own requests and the ones addressed to it', async () => {
    const own = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.dual))
      .send(baseRequestBody({ rawQuery: 'Dual role account needs a plumber.' }));
    expect(own.status).toBe(201);

    const addressed = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(baseRequestBody({
        providerId: actors.dual.provider.id,
        serviceId: undefined,
        rawQuery: 'Addressed to the dual role provider.',
      }));
    expect(addressed.status).toBe(201);

    const response = await request(app)
      .get('/api/v1/service-requests?limit=100')
      .set(authorization(actors.dual));

    expect(response.status).toBe(200);
    const byId = new Map(response.body.serviceRequests.map((item) => [item.id, item]));

    // Its own request keeps the customer identity; the one addressed to it does not.
    expect(byId.get(own.body.serviceRequest.id).customerId).toBe(actors.dual.user.id);
    expect(byId.get(addressed.body.serviceRequest.id)).not.toHaveProperty('customerId');
  });
});

describe('quoting a targeted service request', () => {
  let targeted;

  beforeAll(async () => {
    const created = await createTargetedRequest();
    expect(created.status).toBe(201);
    targeted = created.body.serviceRequest;
  });

  test('an unrelated provider cannot quote', async () => {
    const response = await request(app)
      .post(`/api/v1/service-requests/${targeted.id}/quotes`)
      .set(authorization(actors.outsider))
      .send({ amountMinor: 11000, currency: 'AUD' });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('SERVICE_REQUEST_NOT_FOUND');
  });

  test('a dual-role customer cannot quote on their own request', async () => {
    const own = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.dual))
      .send(baseRequestBody({
        providerId: actors.dual.provider.id,
        serviceId: undefined,
        rawQuery: 'Dual role account quoting itself.',
      }));
    expect(own.status).toBe(201);

    const response = await request(app)
      .post(`/api/v1/service-requests/${own.body.serviceRequest.id}/quotes`)
      .set(authorization(actors.dual))
      .send({ amountMinor: 11000, currency: 'AUD' });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('CANNOT_QUOTE_OWN_REQUEST');
  });

  test('the targeted provider can quote', async () => {
    const response = await request(app)
      .post(`/api/v1/service-requests/${targeted.id}/quotes`)
      .set(authorization(actors.recipient))
      .send({ serviceId: recipientService.id, amountMinor: 11000, currency: 'AUD' });

    expect(response.status).toBe(201);
    expect(response.body.quote.providerId).toBe(actors.recipient.provider.id);
  });

  test('existing status restrictions still apply to the recipient', async () => {
    const created = await createTargetedRequest();
    expect(created.status).toBe(201);

    const cancelled = await request(app)
      .patch(`/api/v1/service-requests/${created.body.serviceRequest.id}`)
      .set(authorization(actors.customer))
      .send({ status: 'cancelled' });
    expect(cancelled.status).toBe(200);

    const response = await request(app)
      .post(`/api/v1/service-requests/${created.body.serviceRequest.id}/quotes`)
      .set(authorization(actors.recipient))
      .send({ amountMinor: 11000, currency: 'AUD' });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('REQUEST_NOT_QUOTABLE');
  });

  test('an unrelated provider cannot list quotes on a targeted request', async () => {
    const response = await request(app)
      .get(`/api/v1/service-requests/${targeted.id}/quotes`)
      .set(authorization(actors.outsider));

    expect(response.status).toBe(404);
  });

  test('the provider lists their own quotes with request summaries', async () => {
    const response = await request(app)
      .get('/api/v1/quotes?status=pending&page=1&limit=20')
      .set(authorization(actors.recipient));

    expect(response.status).toBe(200);
    expect(response.body.quotes.length).toBeGreaterThan(0);
    expect(response.body.pagination).toMatchObject({
      page: 1,
      limit: 20,
    });
    const listedQuote = response.body.quotes.find((item) => item.serviceRequestId === targeted.id);
    expect(listedQuote).toBeDefined();
    expect(listedQuote.providerId).toBe(
      actors.recipient.provider.id,
    );
    expect(listedQuote.request.id).toBe(targeted.id);
    expect(listedQuote.request).not.toHaveProperty('customerId');
  });

  test('a customer cannot use the provider quote listing', async () => {
    const response = await request(app)
      .get('/api/v1/quotes')
      .set(authorization(actors.customer));
    expect(response.status).toBe(403);
  });

  test('a provider quote listing excludes quotes owned by another provider', async () => {
    const createdRequest = await createTargetedRequest('customer', {
      providerId: actors.outsider.provider.id,
      serviceId: undefined,
      rawQuery: 'Request addressed to the outsider provider.',
    });

    expect(createdRequest.status).toBe(201);

    const createdQuote = await request(app)
      .post(
        `/api/v1/service-requests/${createdRequest.body.serviceRequest.id}/quotes`,
      )
      .set(authorization(actors.outsider))
      .send({
        amountMinor: 13000,
        currency: 'AUD',
        message: 'Quote owned by the outsider provider.',
      });

    expect(createdQuote.status).toBe(201);

    const outsiderQuote = createdQuote.body.quote;

    const response = await request(app)
      .get('/api/v1/quotes?limit=100')
      .set(authorization(actors.recipient));

    expect(response.status).toBe(200);

    expect(
      response.body.quotes.map((item) => item.id),
    ).not.toContain(outsiderQuote.id);
  });

  test('a provider filters their quote listing by status', async () => {
    const createdRequest = await createTargetedRequest('customer', {
      rawQuery: 'Request used to test accepted quote filtering.',
    });

    expect(createdRequest.status).toBe(201);

    const createdQuote = await request(app)
      .post(
        `/api/v1/service-requests/${createdRequest.body.serviceRequest.id}/quotes`,
      )
      .set(authorization(actors.recipient))
      .send({
        serviceId: recipientService.id,
        amountMinor: 14000,
        currency: 'AUD',
        message: 'Quote that will be accepted.',
      });

    expect(createdQuote.status).toBe(201);

    const accepted = await request(app)
      .patch(`/api/v1/quotes/${createdQuote.body.quote.id}`)
      .set(authorization(actors.customer))
      .send({ status: 'accepted' });

    expect(accepted.status).toBe(200);
    expect(accepted.body.quote.status).toBe('accepted');

    const response = await request(app)
      .get('/api/v1/quotes?status=accepted&limit=100')
      .set(authorization(actors.recipient));

    expect(response.status).toBe(200);

    expect(
      response.body.quotes.map((item) => item.id),
    ).toContain(createdQuote.body.quote.id);

    expect(
      response.body.quotes.every((item) => item.status === 'accepted'),
    ).toBe(true);
  });
  
});

describe('legacy pre-targeting requests', () => {
  test('a request with no provider stays readable and quotable by any provider', async () => {
    const legacyId = await insertLegacyRequest();

    const read = await request(app)
      .get(`/api/v1/service-requests/${legacyId}`)
      .set(authorization(actors.outsider));
    expect(read.status).toBe(200);
    expect(read.body.serviceRequest.providerId).toBeNull();

    const listed = await request(app)
      .get('/api/v1/service-requests?limit=100')
      .set(authorization(actors.outsider));
    expect(listed.body.serviceRequests.map((item) => item.id)).toContain(legacyId);

    const quoted = await request(app)
      .post(`/api/v1/service-requests/${legacyId}/quotes`)
      .set(authorization(actors.outsider))
      .send({ amountMinor: 10500, currency: 'TRY' });
    expect(quoted.status).toBe(201);
  });
});

describe('submission idempotency', () => {
  test('replaying the same key and payload returns the original request with 200', async () => {
    const submissionId = crypto.randomUUID();
    const body = baseRequestBody({ submissionId, rawQuery: 'Replay me exactly.' });

    const first = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(body);
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(body);
    expect(second.status).toBe(200);
    expect(second.body.serviceRequest.id).toBe(first.body.serviceRequest.id);

    const rows = await db.query(
      'SELECT COUNT(*)::int AS count FROM service_requests WHERE submission_id = $1',
      [submissionId],
    );
    expect(rows.rows[0].count).toBe(1);
  });

  test('the same key with a different payload is a conflict', async () => {
    const submissionId = crypto.randomUUID();

    const first = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(baseRequestBody({ submissionId, rawQuery: 'Original wording.' }));
    expect(first.status).toBe(201);

    const changed = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(baseRequestBody({ submissionId, rawQuery: 'Different wording entirely.' }));

    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe('SUBMISSION_PAYLOAD_MISMATCH');
  });

  test('a later edit to the request does not turn a genuine retry into a conflict', async () => {
    const submissionId = crypto.randomUUID();
    const body = baseRequestBody({ submissionId, rawQuery: 'Retry after an edit.' });

    const first = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(body);
    expect(first.status).toBe(201);

    const edited = await request(app)
      .patch(`/api/v1/service-requests/${first.body.serviceRequest.id}`)
      .set(authorization(actors.customer))
      .send({ description: 'Customer added more detail afterwards.' });
    expect(edited.status).toBe(200);

    const retry = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(body);

    expect(retry.status).toBe(200);
    expect(retry.body.serviceRequest.id).toBe(first.body.serviceRequest.id);
  });

  test('concurrent retries of one submission create a single request', async () => {
    const submissionId = crypto.randomUUID();
    const body = baseRequestBody({ submissionId, rawQuery: 'Sent twice at once.' });

    const [a, b] = await Promise.all([
      request(app).post('/api/v1/service-requests').set(authorization(actors.customer)).send(body),
      request(app).post('/api/v1/service-requests').set(authorization(actors.customer)).send(body),
    ]);

    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.serviceRequest.id).toBe(b.body.serviceRequest.id);

    const rows = await db.query(
      'SELECT COUNT(*)::int AS count FROM service_requests WHERE submission_id = $1',
      [submissionId],
    );
    expect(rows.rows[0].count).toBe(1);
  });

  test('a key is scoped to its customer and never returns another customer request', async () => {
    const submissionId = crypto.randomUUID();
    const body = baseRequestBody({ submissionId, rawQuery: 'Shared key by accident.' });

    const mine = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(body);
    expect(mine.status).toBe(201);

    const theirs = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.otherCustomer))
      .send(body);

    expect(theirs.status).toBe(201);
    expect(theirs.body.serviceRequest.id).not.toBe(mine.body.serviceRequest.id);
    expect(theirs.body.serviceRequest.customerId).toBe(actors.otherCustomer.user.id);
  });

  test('two separate jobs for the same provider and service are both allowed', async () => {
    const first = await createTargetedRequest('customer', { rawQuery: 'Leak at the first address.' });
    const second = await createTargetedRequest('customer', { rawQuery: 'Leak at the second address.' });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.serviceRequest.id).not.toBe(first.body.serviceRequest.id);
  });
});

describe('deletion cannot widen access', () => {
  test('a provider with targeted requests cannot be deleted, so the target can never become NULL', async () => {
    const created = await createTargetedRequest();
    expect(created.status).toBe(201);

    await expect(
      db.query('DELETE FROM providers WHERE id = $1', [actors.recipient.provider.id]),
    ).rejects.toMatchObject({ code: '23503' });

    const still = await db.query('SELECT provider_id FROM service_requests WHERE id = $1', [
      created.body.serviceRequest.id,
    ]);
    expect(still.rows[0].provider_id).toBe(actors.recipient.provider.id);
  });
});

describe('provider decline workflow', () => {
  test(
    'targeted provider declines an open request and closes it',
    async () => {
      const created = await createTargetedRequest(
        'customer',
        {
          rawQuery: 'Decline this request.',
        },
      );

      const serviceRequestId =
        created.body.serviceRequest.id;

      const response = await request(app)
        .patch(
          `/api/v1/service-requests/${serviceRequestId}/provider-response`,
        )
        .set(authorization(actors.recipient))
        .send({
          status: 'declined',
          note: 'Outside my current service capacity.',
        });

      expect(response.status).toBe(200);

      expect(response.body.serviceRequest).toMatchObject({
        id: serviceRequestId,
        status: 'closed',
        providerResponseStatus: 'declined',
        providerResponseNote:
          'Outside my current service capacity.',
      });

      expect(
        response.body.serviceRequest,
      ).not.toHaveProperty('customerId');

      const notification = await db.query(
        `
          SELECT type, metadata
          FROM notifications
          WHERE user_id = $1
            AND type = 'request_declined'
            AND metadata->>'requestId' = $2
        `,
        [
          actors.customer.user.id,
          serviceRequestId,
        ],
      );

      expect(notification.rowCount).toBe(1);
    },
  );

  test(
    'unrelated provider cannot decline the request',
    async () => {
      const created = await createTargetedRequest(
        'customer',
        {
          rawQuery: 'Private provider request.',
        },
      );

      const serviceRequestId =
        created.body.serviceRequest.id;

      const response = await request(app)
        .patch(
          `/api/v1/service-requests/${serviceRequestId}/provider-response`,
        )
        .set(authorization(actors.outsider))
        .send({
          status: 'declined',
          note: 'Not my request.',
        });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe(
        'SERVICE_REQUEST_NOT_FOUND',
      );
    },
  );

  test(
    'customer cannot use the provider response endpoint',
    async () => {
      const created = await createTargetedRequest(
        'customer',
        {
          rawQuery: 'Customer role rejection test.',
        },
      );

      const serviceRequestId =
        created.body.serviceRequest.id;

      const response = await request(app)
        .patch(
          `/api/v1/service-requests/${serviceRequestId}/provider-response`,
        )
        .set(authorization(actors.customer))
        .send({
          status: 'declined',
        });

      expect(response.status).toBe(403);
    },
  );

  test(
    'quoted request cannot be declined',
    async () => {
      const created = await createTargetedRequest(
        'customer',
        {
          rawQuery: 'Quote before decline.',
        },
      );

      const serviceRequestId =
        created.body.serviceRequest.id;

      const quoteResponse = await request(app)
        .post(
          `/api/v1/service-requests/${serviceRequestId}/quotes`,
        )
        .set(authorization(actors.recipient))
        .send({
          amountMinor: 15000,
          currency: 'AUD',
          message: 'Available for this job.',
        });

      expect(quoteResponse.status).toBe(201);

      const declineResponse = await request(app)
        .patch(
          `/api/v1/service-requests/${serviceRequestId}/provider-response`,
        )
        .set(authorization(actors.recipient))
        .send({
          status: 'declined',
        });

      expect(declineResponse.status).toBe(409);
      expect(declineResponse.body.error.code).toBe(
        'REQUEST_NOT_DECLINABLE',
      );
    },
  );

  test(
    'declining twice is idempotent and creates one notification',
    async () => {
      const created = await createTargetedRequest(
        'customer',
        {
          rawQuery: 'Idempotent decline test.',
        },
      );

      const serviceRequestId =
        created.body.serviceRequest.id;

      const decline = () =>
        request(app)
          .patch(
            `/api/v1/service-requests/${serviceRequestId}/provider-response`,
          )
          .set(authorization(actors.recipient))
          .send({
            status: 'declined',
            note: 'Unavailable.',
          });

      const firstResponse = await decline();
      const secondResponse = await decline();

      expect(firstResponse.status).toBe(200);
      expect(secondResponse.status).toBe(200);

      expect(
        secondResponse.body.serviceRequest
          .providerResponseStatus,
      ).toBe('declined');

      const notificationCount = await db.query(
        `
          SELECT COUNT(*)::integer AS count
          FROM notifications
          WHERE user_id = $1
            AND type = 'request_declined'
            AND metadata->>'requestId' = $2
        `,
        [
          actors.customer.user.id,
          serviceRequestId,
        ],
      );

      expect(
        notificationCount.rows[0].count,
      ).toBe(1);
    },
  );

  test(
    'declined request cannot receive a quote',
    async () => {
      const created = await createTargetedRequest(
        'customer',
        {
          rawQuery: 'Cannot quote after decline.',
        },
      );

      const serviceRequestId =
        created.body.serviceRequest.id;

      const declineResponse = await request(app)
        .patch(
          `/api/v1/service-requests/${serviceRequestId}/provider-response`,
        )
        .set(authorization(actors.recipient))
        .send({
          status: 'declined',
        });

      expect(declineResponse.status).toBe(200);

      const quoteResponse = await request(app)
        .post(
          `/api/v1/service-requests/${serviceRequestId}/quotes`,
        )
        .set(authorization(actors.recipient))
        .send({
          amountMinor: 15000,
          currency: 'AUD',
          message: 'Late quote.',
        });

      expect(quoteResponse.status).toBe(409);
      expect(quoteResponse.body.error.code).toBe(
        'REQUEST_NOT_QUOTABLE',
      );
    },
  );

  test(
    'provider filters addressed requests by provider response status',
    async () => {
      const declinedRequest =
        await createTargetedRequest('customer', {
          rawQuery: 'Request that will be declined.',
        });

      const pendingRequest =
        await createTargetedRequest('customer', {
          rawQuery: 'Request that remains pending.',
        });

      expect(declinedRequest.status).toBe(201);
      expect(pendingRequest.status).toBe(201);

      const declinedRequestId =
        declinedRequest.body.serviceRequest.id;

      const pendingRequestId =
        pendingRequest.body.serviceRequest.id;

      const declineResponse = await request(app)
        .patch(
          `/api/v1/service-requests/${declinedRequestId}/provider-response`,
        )
        .set(authorization(actors.recipient))
        .send({
          status: 'declined',
          note: 'Unable to take this request.',
        });

      expect(declineResponse.status).toBe(200);

      const response = await request(app)
        .get(
          '/api/v1/service-requests'
          + '?providerResponseStatus=declined'
          + '&page=1&limit=100',
        )
        .set(authorization(actors.recipient));

      expect(response.status).toBe(200);

      const returnedIds =
        response.body.serviceRequests.map(
          (serviceRequest) => serviceRequest.id,
        );

      expect(returnedIds).toContain(declinedRequestId);
      expect(returnedIds).not.toContain(pendingRequestId);

      expect(
        response.body.serviceRequests.every(
          (serviceRequest) =>
            serviceRequest.providerResponseStatus
            === 'declined',
        ),
      ).toBe(true);
    },
  );

  test(
    'rejects an invalid provider response status filter',
    async () => {
      const response = await request(app)
        .get(
          '/api/v1/service-requests'
          + '?providerResponseStatus=unknown',
        )
        .set(authorization(actors.recipient));

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe(
        'VALIDATION_ERROR',
      );
    },
  );

  test('target provider can request more information', async () => {
    const createResponse = await createTargetedRequest();
    expect(createResponse.status).toBe(201);

    const serviceRequest = createResponse.body.serviceRequest;

    const response = await request(app)
      .post(
        `/api/v1/service-requests/${serviceRequest.id}/information-requests`,
      )
      .set(authorization(actors.recipient))
      .send({
        message:
          'Please upload a photo of the damaged area.',
      });

    expect(response.status).toBe(201);
    expect(response.body.serviceRequest.status)
      .toBe('open');
    expect(
      response.body.serviceRequest.providerResponseStatus,
    ).toBe('needs_information');

    expect(response.body.conversation.serviceRequestId)
      .toBe(serviceRequest.id);
    expect(response.body.message.body)
      .toBe(
        'Please upload a photo of the damaged area.',
      );
  });

  test('provider can confirm that information is sufficient',async () => {
    const createResponse = await createTargetedRequest();
    expect(createResponse.status).toBe(201);

    const serviceRequest = createResponse.body.serviceRequest;
    const informationResponse = await request(app)
      .post(
        `/api/v1/service-requests/${serviceRequest.id}/information-requests`,
      )
      .set(authorization(actors.recipient))
      .send({
        message:
          'Please provide the appliance model.',
      });

    expect(informationResponse.status).toBe(201);
    expect(
      informationResponse.body.serviceRequest
        .status,
    ).toBe('open');
    expect(
      informationResponse.body.serviceRequest
        .providerResponseStatus,
    ).toBe('needs_information');
    expect(
      informationResponse.body.serviceRequest
        .providerResponseUpdatedAt,
    ).not.toBeNull();

    const response = await request(app)
      .patch(
        `/api/v1/service-requests/${serviceRequest.id}/provider-response`,
      )
      .set(authorization(actors.recipient))
      .send({
        status: 'pending',
      });

    expect(response.status).toBe(200);
    expect(
      response.body.serviceRequest.status,
    ).toBe('open');
    expect(
      response.body.serviceRequest
        .providerResponseStatus,
    ).toBe('pending');
    expect(
      response.body.serviceRequest
        .providerResponseNote,
    ).toBeNull();
    expect(
      response.body.serviceRequest
        .providerResponseUpdatedAt,
    ).toBeNull();
  },
);

  test('creating a quote clears needs_information automatically', async () => {
    const createResponse = await createTargetedRequest();
    expect(createResponse.status).toBe(201);
    const serviceRequest = createResponse.body.serviceRequest;

    const informationResponse = await request(app)
      .post(
        `/api/v1/service-requests/${serviceRequest.id}/information-requests`,
      )
      .set(authorization(actors.recipient))
      .send({
        message:
          'Please provide the appliance model.',
      });

    expect(informationResponse.status).toBe(201);
    expect(
      informationResponse.body.serviceRequest
        .status,
    ).toBe('open');
    expect(
      informationResponse.body.serviceRequest
        .providerResponseStatus,
    ).toBe('needs_information');
    expect(
      informationResponse.body.serviceRequest
        .providerResponseUpdatedAt,
    ).not.toBeNull();

    const quoteResponse = await request(app)
      .post(
        `/api/v1/service-requests/${serviceRequest.id}/quotes`,
      )
      .set(authorization(actors.recipient))
      .send({
        amountMinor: 12500,
        currency: serviceRequest.currency,
        message: 'I can complete this work.',
      });

    expect(quoteResponse.status).toBe(201);
    expect(quoteResponse.body.quote.status)
      .toBe('pending');
    expect(
      quoteResponse.body.quote.serviceRequestId,
    ).toBe(serviceRequest.id);

    const requestResponse = await request(app)
      .get(
        `/api/v1/service-requests/${serviceRequest.id}`,
      )
      .set(authorization(actors.recipient));

    expect(requestResponse.status).toBe(200);
    expect(
      requestResponse.body.serviceRequest.status,
    ).toBe('quoted');
    expect(
      requestResponse.body.serviceRequest
        .providerResponseStatus,
    ).toBe('pending');
    expect(
      requestResponse.body.serviceRequest
        .providerResponseNote,
    ).toBeNull();
    expect(
      requestResponse.body.serviceRequest
        .providerResponseUpdatedAt,
    ).toBeNull();
  },
);
});

describe('provider decline reason codes', () => {
  async function decline(body, rawQuery) {
    const created = await createTargetedRequest('customer', { rawQuery });
    return request(app)
      .patch(`/api/v1/service-requests/${created.body.serviceRequest.id}/provider-response`)
      .set(authorization(actors.recipient))
      .send(body);
  }

  test('a note-only decline from an older client stores no reason code', async () => {
    const response = await decline({ status: 'declined', note: 'Outside my service area' }, 'Note-only decline.');
    expect(response.status).toBe(200);
    expect(response.body.serviceRequest).toMatchObject({
      providerResponseStatus: 'declined',
      providerResponseReason: null,
      providerResponseNote: 'Outside my service area',
    });
  });

  test('a preset decline returns its reason code with the note', async () => {
    const response = await decline({ status: 'declined', reason: 'service_area', note: 'Outside my service area' }, 'Preset decline.');
    expect(response.status).toBe(200);
    expect(response.body.serviceRequest).toMatchObject({ providerResponseReason: 'service_area', providerResponseNote: 'Outside my service area' });
    const stored = await db.query('SELECT provider_response_reason FROM service_requests WHERE id = $1', [response.body.serviceRequest.id]);
    expect(stored.rows[0].provider_response_reason).toBe('service_area');
  });

  test('an Other decline keeps the typed note exactly', async () => {
    const response = await decline({ status: 'declined', reason: 'other', note: 'Outside my service area' }, 'Other decline.');
    expect(response.status).toBe(200);
    expect(response.body.serviceRequest).toMatchObject({ providerResponseReason: 'other', providerResponseNote: 'Outside my service area' });
  });

  test('unknown reason codes and reasons on a pending response are rejected', async () => {
    const unknown = await decline({ status: 'declined', reason: 'too_busy' }, 'Unknown reason.');
    expect(unknown.status).toBe(400);
    const pending = await decline({ status: 'pending', reason: 'other' }, 'Reason on pending.');
    expect(pending.status).toBe(400);
  });

  test('the database rejects a reason code on a response that is not declined', async () => {
    const created = await createTargetedRequest('customer', { rawQuery: 'Constraint check.' });
    await expect(db.query(
      "UPDATE service_requests SET provider_response_reason = 'other' WHERE id = $1",
      [created.body.serviceRequest.id],
    )).rejects.toMatchObject({ code: '23514' });
  });
});

describe('quote decision notifications', () => {
  test('accepting a quote notifies its provider', async () => {
    const createResponse =
      await createTargetedRequest();

    expect(createResponse.status).toBe(201);

    const serviceRequest =
      createResponse.body.serviceRequest;

    const quote = await createQuoteFor(
      serviceRequest.id,
    );

    const decision = await request(app)
      .patch(`/api/v1/quotes/${quote.id}`)
      .set(authorization(actors.customer))
      .send({
        status: 'accepted',
      });

    expect(decision.status).toBe(200);
    expect(decision.body.quote.status)
      .toBe('accepted');

    const notifications =
      await findQuoteNotifications(
        actors.recipient.user.id,
        'quote_accepted',
        quote.id,
      );

    expect(notifications.rowCount).toBe(1);
    expect(
      notifications.rows[0].metadata,
    ).toMatchObject({
      quoteId: quote.id,
      requestId: serviceRequest.id,
      status: 'accepted',
    });
  });

  test('rejecting a quote notifies its provider', async () => {
    const createResponse =
      await createTargetedRequest();

    expect(createResponse.status).toBe(201);

    const serviceRequest =
      createResponse.body.serviceRequest;

    const quote = await createQuoteFor(
      serviceRequest.id,
    );

    const decision = await request(app)
      .patch(`/api/v1/quotes/${quote.id}`)
      .set(authorization(actors.customer))
      .send({
        status: 'rejected',
      });

    expect(decision.status).toBe(200);
    expect(decision.body.quote.status)
      .toBe('rejected');

    const notifications =
      await findQuoteNotifications(
        actors.recipient.user.id,
        'quote_rejected',
        quote.id,
      );

    expect(notifications.rowCount).toBe(1);
    expect(
      notifications.rows[0].metadata,
    ).toMatchObject({
      quoteId: quote.id,
      requestId: serviceRequest.id,
      status: 'rejected',
      reason: 'customer_rejected',
    });
  });

  test('withdrawing a quote notifies the customer', async () => {
    const createResponse =
      await createTargetedRequest();

    expect(createResponse.status).toBe(201);

    const serviceRequest =
      createResponse.body.serviceRequest;

    const quote = await createQuoteFor(
      serviceRequest.id,
    );

    const decision = await request(app)
      .patch(`/api/v1/quotes/${quote.id}`)
      .set(authorization(actors.recipient))
      .send({
        status: 'withdrawn',
      });

    expect(decision.status).toBe(200);
    expect(decision.body.quote.status)
      .toBe('withdrawn');

    const notifications =
      await findQuoteNotifications(
        actors.customer.user.id,
        'quote_withdrawn',
        quote.id,
      );

    expect(notifications.rowCount).toBe(1);
    expect(
      notifications.rows[0].metadata,
    ).toMatchObject({
      quoteId: quote.id,
      requestId: serviceRequest.id,
      providerId: actors.recipient.provider.id,
      status: 'withdrawn',
    });
  });

  test('accepting one legacy quote notifies automatically rejected providers',
    async () => {
      const serviceRequestId =
        await insertLegacyRequest();

      const acceptedQuote = await createQuoteFor(
        serviceRequestId,
        'recipient',
      );

      const rejectedQuote = await createQuoteFor(
        serviceRequestId,
        'outsider',
      );

      const decision = await request(app)
        .patch(
          `/api/v1/quotes/${acceptedQuote.id}`,
        )
        .set(authorization(actors.customer))
        .send({
          status: 'accepted',
        });

      expect(decision.status).toBe(200);

      const rejectedQuoteResult = await db.query(
        `
        SELECT status
        FROM quotes
        WHERE id = $1
      `,
        [rejectedQuote.id],
      );

      expect(
        rejectedQuoteResult.rows[0].status,
      ).toBe('rejected');

      const notifications =
        await findQuoteNotifications(
          actors.outsider.user.id,
          'quote_rejected',
          rejectedQuote.id,
        );

      expect(notifications.rowCount).toBe(1);
      expect(
        notifications.rows[0].metadata,
      ).toMatchObject({
        quoteId: rejectedQuote.id,
        requestId: serviceRequestId,
        status: 'rejected',
        reason: 'another_quote_accepted',
        acceptedQuoteId: acceptedQuote.id,
      });
    },
  );

  test('editing quote content does not create a decision notification', async () => {
    const createResponse =
      await createTargetedRequest();

    expect(createResponse.status).toBe(201);

    const serviceRequest =
      createResponse.body.serviceRequest;

    const quote = await createQuoteFor(
      serviceRequest.id,
    );

    const response = await request(app)
      .patch(`/api/v1/quotes/${quote.id}`)
      .set(authorization(actors.recipient))
      .send({
        amountMinor: 13500,
      });

    expect(response.status).toBe(200);
    expect(response.body.quote.amountMinor)
      .toBe(13500);
    expect(response.body.quote.status)
      .toBe('pending');

    const result = await db.query(
      `
      SELECT COUNT(*)::integer AS count
      FROM notifications
      WHERE metadata ->> 'quoteId' = $1
        AND type IN (
          'quote_accepted',
          'quote_rejected',
          'quote_withdrawn'
        )
    `,
      [quote.id],
    );

    expect(result.rows[0].count).toBe(0);
  });

  test('a decided quote cannot create another decision notification', async () => {
    const createResponse =
      await createTargetedRequest();

    const serviceRequest =
      createResponse.body.serviceRequest;

    const quote = await createQuoteFor(
      serviceRequest.id,
    );

    await request(app)
      .patch(`/api/v1/quotes/${quote.id}`)
      .set(authorization(actors.customer))
      .send({
        status: 'rejected',
      })
      .expect(200);

    const repeated = await request(app)
      .patch(`/api/v1/quotes/${quote.id}`)
      .set(authorization(actors.customer))
      .send({
        status: 'rejected',
      });

    expect(repeated.status).toBe(409);

    const notifications =
      await findQuoteNotifications(
        actors.recipient.user.id,
        'quote_rejected',
        quote.id,
      );

    expect(notifications.rowCount).toBe(1);
  });
});

describe('operational suspension in request and quote workflow', () => {
  function operationalRequest(overrides = {}) {
    return baseRequestBody({
      providerId: actors.outsider.provider.id,
      serviceId: undefined,
      ...overrides,
    });
  }

  async function createOperationalRequest(overrides = {}) {
    return request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(operationalRequest(overrides));
  }

  async function setOperationalStatus(operationalStatus) {
    const response = await request(app)
      .patch(
        `/api/v1/admin/providers/${actors.outsider.provider.id}/status`,
      )
      .set(authorization(actors.admin))
      .send({ operationalStatus });

    expect(response.status).toBe(200);
  }

  afterEach(async () => {
    await setOperationalStatus('active');
  });

  test('blocks a new request but preserves reads and an identical submission replay', async () => {
    const body = operationalRequest({
      submissionId: crypto.randomUUID(),
      rawQuery: 'Request submitted before operating suspension.',
    });

    const existing = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(body);
    expect(existing.status).toBe(201);

    await setOperationalStatus('suspended');

    const newRequest = await createOperationalRequest({
      rawQuery: 'A different request after suspension.',
    });
    expect(newRequest.status).toBe(409);
    expect(newRequest.body.error.code).toBe('PROVIDER_SUSPENDED');

    const replay = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send(body);
    expect(replay.status).toBe(200);
    expect(replay.body.serviceRequest.id)
      .toBe(existing.body.serviceRequest.id);

    const detail = await request(app)
      .get(`/api/v1/service-requests/${existing.body.serviceRequest.id}`)
      .set(authorization(actors.outsider));
    expect(detail.status).toBe(200);
    expect(detail.body.serviceRequest.id)
      .toBe(existing.body.serviceRequest.id);

    const listed = await request(app)
      .get('/api/v1/service-requests?limit=100')
      .set(authorization(actors.outsider));
    expect(listed.status).toBe(200);
    expect(listed.body.serviceRequests.map((item) => item.id))
      .toContain(existing.body.serviceRequest.id);

    await setOperationalStatus('active');

    const restored = await createOperationalRequest({
      rawQuery: 'A new request after operating restoration.',
    });
    expect(restored.status).toBe(201);
  });

  test('blocks opening a draft request after suspension', async () => {
    const created = await createOperationalRequest({
      status: 'draft',
      rawQuery: 'Draft awaiting publication.',
    });
    expect(created.status).toBe(201);

    await setOperationalStatus('suspended');

    const opened = await request(app)
      .patch(`/api/v1/service-requests/${created.body.serviceRequest.id}`)
      .set(authorization(actors.customer))
      .send({ status: 'open' });

    expect(opened.status).toBe(409);
    expect(opened.body.error.code).toBe('PROVIDER_SUSPENDED');

    const stored = await db.query(
      'SELECT status FROM service_requests WHERE id = $1',
      [created.body.serviceRequest.id],
    );
    expect(stored.rows[0].status).toBe('draft');
  });

  test('blocks a new quote on a request received before suspension', async () => {
    const created = await createOperationalRequest();
    expect(created.status).toBe(201);

    await setOperationalStatus('suspended');

    const quote = await request(app)
      .post(
        `/api/v1/service-requests/${created.body.serviceRequest.id}/quotes`,
      )
      .set(authorization(actors.outsider))
      .send({ amountMinor: 12500, currency: 'AUD' });

    expect(quote.status).toBe(409);
    expect(quote.body.error.code).toBe('PROVIDER_SUSPENDED');

    const stored = await db.query(
      'SELECT COUNT(*)::int AS count FROM quotes WHERE service_request_id = $1',
      [created.body.serviceRequest.id],
    );
    expect(stored.rows[0].count).toBe(0);
  });

  test('blocks quote content changes and customer acceptance while preserving the quote', async () => {
    const created = await createOperationalRequest();
    expect(created.status).toBe(201);

    const quote = await createQuoteFor(
      created.body.serviceRequest.id,
      'outsider',
    );

    await setOperationalStatus('suspended');

    const edited = await request(app)
      .patch(`/api/v1/quotes/${quote.id}`)
      .set(authorization(actors.outsider))
      .send({ amountMinor: 13500 });
    expect(edited.status).toBe(409);
    expect(edited.body.error.code).toBe('PROVIDER_SUSPENDED');

    const mixedWithdrawal = await request(app)
      .patch(`/api/v1/quotes/${quote.id}`)
      .set(authorization(actors.outsider))
      .send({ status: 'withdrawn', amountMinor: 13500 });
    expect(mixedWithdrawal.status).toBe(409);
    expect(mixedWithdrawal.body.error.code).toBe('PROVIDER_SUSPENDED');

    const accepted = await request(app)
      .patch(`/api/v1/quotes/${quote.id}`)
      .set(authorization(actors.customer))
      .send({ status: 'accepted' });
    expect(accepted.status).toBe(409);
    expect(accepted.body.error.code).toBe('PROVIDER_SUSPENDED');

    const detail = await request(app)
      .get(`/api/v1/quotes/${quote.id}`)
      .set(authorization(actors.outsider));
    expect(detail.status).toBe(200);

    const stored = await db.query(
      'SELECT status, amount_minor FROM quotes WHERE id = $1',
      [quote.id],
    );
    expect(stored.rows[0].status).toBe('pending');
    expect(BigInt(stored.rows[0].amount_minor)).toBe(12500n);
  });

  test('allows information requests and declines but blocks returning to pending', async () => {
    const clarificationRequest = await createOperationalRequest({
      rawQuery: 'Clarification needed before suspension.',
    });
    const declineRequest = await createOperationalRequest({
      rawQuery: 'Request to decline after suspension.',
    });
    expect(clarificationRequest.status).toBe(201);
    expect(declineRequest.status).toBe(201);

    await setOperationalStatus('suspended');

    const clarification = await request(app)
      .post(
        `/api/v1/service-requests/${clarificationRequest.body.serviceRequest.id}/information-requests`,
      )
      .set(authorization(actors.outsider))
      .send({ message: 'Please clarify the work already requested.' });
    expect(clarification.status).toBe(201);
    expect(clarification.body.serviceRequest.providerResponseStatus)
      .toBe('needs_information');

    const pending = await request(app)
      .patch(
        `/api/v1/service-requests/${clarificationRequest.body.serviceRequest.id}/provider-response`,
      )
      .set(authorization(actors.outsider))
      .send({ status: 'pending' });
    expect(pending.status).toBe(409);
    expect(pending.body.error.code).toBe('PROVIDER_SUSPENDED');

    const declined = await request(app)
      .patch(
        `/api/v1/service-requests/${declineRequest.body.serviceRequest.id}/provider-response`,
      )
      .set(authorization(actors.outsider))
      .send({ status: 'declined', note: 'Unable to take this job.' });
    expect(declined.status).toBe(200);
    expect(declined.body.serviceRequest.status).toBe('closed');
  });

  test('allows pure quote withdrawal and customer rejection', async () => {
    const withdrawalRequest = await createOperationalRequest({
      rawQuery: 'Quote to withdraw after suspension.',
    });
    const rejectionRequest = await createOperationalRequest({
      rawQuery: 'Quote for customer rejection after suspension.',
    });
    expect(withdrawalRequest.status).toBe(201);
    expect(rejectionRequest.status).toBe(201);

    const withdrawalQuote = await createQuoteFor(
      withdrawalRequest.body.serviceRequest.id,
      'outsider',
    );
    const rejectionQuote = await createQuoteFor(
      rejectionRequest.body.serviceRequest.id,
      'outsider',
    );

    await setOperationalStatus('suspended');

    const withdrawn = await request(app)
      .patch(`/api/v1/quotes/${withdrawalQuote.id}`)
      .set(authorization(actors.outsider))
      .send({ status: 'withdrawn' });
    expect(withdrawn.status).toBe(200);
    expect(withdrawn.body.quote.status).toBe('withdrawn');

    const rejected = await request(app)
      .patch(`/api/v1/quotes/${rejectionQuote.id}`)
      .set(authorization(actors.customer))
      .send({ status: 'rejected' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.quote.status).toBe('rejected');
  });
});
