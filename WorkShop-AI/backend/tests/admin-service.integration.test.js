const request = require('supertest');
const { dropTestSchema, installTestSchema } = require('./helpers/test-schema');

jest.mock('../src/services/google.service', () => ({
  buildAuthorizationUrl: jest.fn(() => 'https://accounts.google.com/o/oauth2/v2/auth'),
  createState: jest.fn(() => 'test-oauth-state'),
  exchangeCodeForProfile: jest.fn(),
  verifyGoogleIdToken: jest.fn(),
}));

const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');
const marketplaceRepository = require('../src/repositories/marketplace.repository');

jest.setTimeout(60_000);

const adminPath = '/api/v1/admin/services';
const password = 'Admin-Service-Test-Password-42';
let nextActor = 0;
let admin;
let customer;
let provider;
let otherProvider;
let categoryId;
let locationId;

function bearer(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

async function registerActor(name) {
  nextActor += 1;
  const email = `admin-service-${nextActor}@example.test`;
  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({ name, email, password });
  expect(response.status).toBe(201);
  return {
    id: response.body.user.id,
    accessToken: response.body.tokens.accessToken,
    refreshToken: response.body.tokens.refreshToken,
  };
}

async function refreshActor(actor) {
  const response = await request(app)
    .post('/api/v1/auth/refresh')
    .send({ refreshToken: actor.refreshToken });
  expect(response.status).toBe(200);
  return {
    ...actor,
    accessToken: response.body.tokens.accessToken,
    refreshToken: response.body.tokens.refreshToken,
  };
}

async function createProvider(name, businessName) {
  const actor = await registerActor(name);
  const response = await request(app)
    .post('/api/v1/providers')
    .set(bearer(actor))
    .send({ businessName });
  expect(response.status).toBe(201);
  return {
    ...(await refreshActor(actor)),
    providerId: response.body.provider.id,
  };
}

async function createService(actor, title) {
  const response = await request(app)
    .post('/api/v1/services')
    .set(bearer(actor))
    .send({
      categoryId,
      title,
      description: 'Admin moderation integration fixture.',
      priceMinor: 12000,
      currency: 'AUD',
      status: 'active',
    });
  expect(response.status).toBe(201);
  return response.body.service;
}

async function createRequestAndQuote(service) {
  const createdRequest = await request(app)
    .post('/api/v1/service-requests')
    .set(bearer(customer))
    .send({
      rawQuery: 'Please repair the wiring.',
      description: 'Existing historical service request.',
      categoryId,
      locationId,
      providerId: provider.providerId,
      serviceId: service.id,
      currency: 'AUD',
      urgency: 'normal',
    });
  expect(createdRequest.status).toBe(201);

  // Deliberately omit quote.serviceId: the historical request still identifies
  // the removed Service and must block new commitments.
  const createdQuote = await request(app)
    .post(`/api/v1/service-requests/${createdRequest.body.serviceRequest.id}/quotes`)
    .set(bearer(provider))
    .send({ amountMinor: 13000, currency: 'AUD', message: 'Existing quote.' });
  expect(createdQuote.status).toBe(201);
  expect(createdQuote.body.quote.serviceId).toBeNull();
  return {
    serviceRequestId: createdRequest.body.serviceRequest.id,
    quoteId: createdQuote.body.quote.id,
  };
}

async function removeService(serviceId, reason = 'Unsafe wiring reported.') {
  return request(app)
    .patch(`${adminPath}/${serviceId}/remove`)
    .set(bearer(admin))
    .send({ reason });
}

function targetedRequestBody(service) {
  return {
    rawQuery: 'Please repair the wiring.',
    description: 'Service removal concurrency fixture.',
    categoryId,
    locationId,
    providerId: provider.providerId,
    serviceId: service.id,
    currency: 'AUD',
    urgency: 'normal',
  };
}

async function waitForBlockedBy(blockerPid) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const result = await getPool().query(
      `SELECT EXISTS (
         SELECT 1 FROM pg_stat_activity activity
         WHERE activity.datname = current_database()
           AND $1 = ANY(pg_blocking_pids(activity.pid))
       ) AS blocked`,
      [blockerPid],
    );
    if (result.rows[0].blocked) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return false;
}

async function createWhileRemovalIsUncommitted(service, startCreation) {
  const holder = await getPool().connect();
  let transactionOpen = false;
  let creationPromise;
  try {
    await holder.query('BEGIN');
    transactionOpen = true;
    const pid = (await holder.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    await holder.query(
      `UPDATE services
       SET status = 'inactive', admin_removed_at = now(),
           admin_removal_reason = 'Unsafe listing.'
       WHERE id = $1`,
      [service.id],
    );

    creationPromise = startCreation();
    expect(await waitForBlockedBy(pid)).toBe(true);

    await holder.query('COMMIT');
    transactionOpen = false;
    return await creationPromise;
  } finally {
    if (transactionOpen) await holder.query('ROLLBACK');
    holder.release();
    if (creationPromise) await creationPromise.catch(() => {});
  }
}

beforeAll(async () => {
  await installTestSchema();
  const database = getPool();
  const category = await database.query(
    "SELECT id FROM categories WHERE slug = 'electrician'",
  );
  categoryId = category.rows[0].id;
  const location = await database.query(
    `INSERT INTO locations (country_code, city, latitude, longitude)
     VALUES ('AU', 'Sydney', -33.8688, 151.2093) RETURNING id`,
  );
  locationId = location.rows[0].id;

  admin = await registerActor('Service Admin');
  await database.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE code = 'admin'`,
    [admin.id],
  );
  admin = await refreshActor(admin);
  customer = await registerActor('Service Customer');
  provider = await createProvider('Service Provider', 'Copperline Electrical');
  otherProvider = await createProvider('Other Provider', 'Brightwire Electrical');
});

afterAll(async () => {
  await closePool();
  await dropTestSchema();
});

test('admin access, pagination, title/provider/status filters and detail', async () => {
  const first = await createService(provider, 'Audit Copperline Switchboard');
  const second = await createService(otherProvider, 'Audit Brightwire Lights');

  const anonymous = await request(app).get(adminPath);
  expect(anonymous.status).toBe(401);
  const denied = await request(app).get(adminPath).set(bearer(customer));
  expect(denied.status).toBe(403);

  const pageOne = await request(app)
    .get(adminPath)
    .set(bearer(admin))
    .query({ q: 'Audit', page: 1, limit: 1 });
  const pageTwo = await request(app)
    .get(adminPath)
    .set(bearer(admin))
    .query({ q: 'Audit', page: 2, limit: 1 });
  expect(pageOne.status).toBe(200);
  expect(pageTwo.status).toBe(200);
  expect(pageOne.body.pagination).toEqual({
    page: 1, limit: 1, total: 2, totalPages: 2,
  });
  expect(new Set([
    ...pageOne.body.services,
    ...pageTwo.body.services,
  ].map((service) => service.id))).toEqual(new Set([first.id, second.id]));

  const byProvider = await request(app)
    .get(adminPath)
    .set(bearer(admin))
    .query({ q: 'Copperline', providerId: provider.providerId, status: 'active' });
  expect(byProvider.status).toBe(200);
  expect(byProvider.body.services.map((service) => service.id)).toContain(first.id);
  expect(byProvider.body.services.map((service) => service.id)).not.toContain(second.id);

  const detail = await request(app)
    .get(`${adminPath}/${first.id}`)
    .set(bearer(admin));
  expect(detail.status).toBe(200);
  expect(detail.body.service).toMatchObject({
    id: first.id,
    providerId: provider.providerId,
    provider: { businessName: 'Copperline Electrical' },
  });
});

test('admin soft removal hides Service and preserves the request and pending Quote', async () => {
  const service = await createService(provider, 'Copperline Safety Audit');
  const historical = await createRequestAndQuote(service);
  const visibleBefore = await request(app).get('/api/v1/services');
  expect(visibleBefore.status).toBe(200);
  expect(visibleBefore.body.services.map((item) => item.id)).toContain(service.id);
  const searchBefore = await request(app)
    .get('/api/v1/search')
    .query({ q: 'Copperline Safety Audit' });
  expect(searchBefore.status).toBe(200);
  expect(searchBefore.body.results.map((item) => item.serviceId)).toContain(service.id);

  const denied = await request(app)
    .patch(`${adminPath}/${service.id}/remove`)
    .set(bearer(provider))
    .send({ reason: 'Not authorized.' });
  expect(denied.status).toBe(403);
  const invalidReason = await removeService(service.id, '   ');
  expect(invalidReason.status).toBe(400);

  const removed = await removeService(service.id, '  Unsafe wiring reported.  ');
  expect(removed.status).toBe(200);
  expect(removed.body.service).toMatchObject({
    id: service.id,
    status: 'inactive',
    adminRemovalReason: 'Unsafe wiring reported.',
  });
  expect(removed.body.service.adminRemovedAt).toBeTruthy();

  const repeated = await removeService(service.id);
  expect(repeated.status).toBe(409);
  expect(repeated.body.error.code).toBe('SERVICE_ALREADY_REMOVED');

  const publicList = await request(app).get('/api/v1/services');
  expect(publicList.status).toBe(200);
  expect(publicList.body.services.map((item) => item.id)).not.toContain(service.id);
  const publicDetail = await request(app).get(`/api/v1/services/${service.id}`);
  expect(publicDetail.status).toBe(404);
  const search = await request(app)
    .get('/api/v1/search')
    .query({ q: 'Copperline Safety Audit' });
  expect(search.status).toBe(200);
  expect(search.body.results.map((item) => item.serviceId)).not.toContain(service.id);

  const ownerDetail = await request(app)
    .get(`/api/v1/services/${service.id}`)
    .set(bearer(provider));
  expect(ownerDetail.status).toBe(200);
  expect(ownerDetail.body.service).toMatchObject({
    status: 'inactive',
    adminRemovalReason: 'Unsafe wiring reported.',
  });
  const reactivate = await request(app)
    .patch(`/api/v1/services/${service.id}`)
    .set(bearer(provider))
    .send({ status: 'active' });
  expect(reactivate.status).toBe(409);
  expect(reactivate.body.error.code).toBe('SERVICE_ADMIN_REMOVED');

  const accept = await request(app)
    .patch(`/api/v1/quotes/${historical.quoteId}`)
    .set(bearer(customer))
    .send({ status: 'accepted' });
  expect(accept.status).toBe(409);
  expect(accept.body.error.code).toBe('SERVICE_ADMIN_REMOVED');

  const rows = await getPool().query(
    `SELECT sr.service_id, q.status, q.service_id AS quote_service_id
     FROM service_requests sr
     JOIN quotes q ON q.service_request_id = sr.id
     WHERE sr.id = $1 AND q.id = $2`,
    [historical.serviceRequestId, historical.quoteId],
  );
  expect(rows.rowCount).toBe(1);
  expect(rows.rows[0]).toMatchObject({
    service_id: service.id,
    status: 'pending',
    quote_service_id: null,
  });
});

test('accepted historical Quote cannot create a new Booking after removal', async () => {
  const service = await createService(provider, 'Copperline Booking Boundary');
  const historical = await createRequestAndQuote(service);
  const accepted = await request(app)
    .patch(`/api/v1/quotes/${historical.quoteId}`)
    .set(bearer(customer))
    .send({ status: 'accepted' });
  expect(accepted.status).toBe(200);

  const removed = await removeService(service.id, 'Provider must correct the listing.');
  expect(removed.status).toBe(200);
  const booking = await request(app)
    .post('/api/v1/bookings')
    .set(bearer(customer))
    .send({
      quoteId: historical.quoteId,
      locationId,
      startsAt: '2030-01-14T09:00:00+11:00',
      endsAt: '2030-01-14T11:00:00+11:00',
    });
  expect(booking.status).toBe(409);
  expect(booking.body.error.code).toBe('SERVICE_ADMIN_REMOVED');

  const persisted = await getPool().query(
    `SELECT sr.service_id, q.status
     FROM service_requests sr
     JOIN quotes q ON q.service_request_id = sr.id
     WHERE sr.id = $1 AND q.id = $2`,
    [historical.serviceRequestId, historical.quoteId],
  );
  expect(persisted.rowCount).toBe(1);
  expect(persisted.rows[0]).toMatchObject({
    service_id: service.id,
    status: 'accepted',
  });
});

test('an uncommitted removal blocks a new Service Request until the removed state is visible', async () => {
  const service = await createService(provider, 'Concurrent Request Boundary');
  const creation = await createWhileRemovalIsUncommitted(service, () => request(app)
    .post('/api/v1/service-requests')
    .set(bearer(customer))
    .send(targetedRequestBody(service))
    .then((response) => response));

  expect(creation.status).toBe(400);
  expect(creation.body.error.code).toBe('INVALID_SERVICE');
  const stored = await getPool().query(
    'SELECT COUNT(*)::int AS count FROM service_requests WHERE service_id = $1',
    [service.id],
  );
  expect(stored.rows[0].count).toBe(0);
});

test('an uncommitted removal blocks a new Quote on a historical Request', async () => {
  const service = await createService(provider, 'Concurrent Quote Boundary');
  const originalRequest = await request(app)
    .post('/api/v1/service-requests')
    .set(bearer(customer))
    .send(targetedRequestBody(service));
  expect(originalRequest.status).toBe(201);

  const creation = await createWhileRemovalIsUncommitted(service, () => request(app)
    .post(`/api/v1/service-requests/${originalRequest.body.serviceRequest.id}/quotes`)
    .set(bearer(provider))
    .send({ amountMinor: 13000, currency: 'AUD', message: 'New quote.' })
    .then((response) => response));

  expect(creation.status).toBe(400);
  expect(creation.body.error.code).toBe('INVALID_SERVICE');
  const stored = await getPool().query(
    'SELECT COUNT(*)::int AS count FROM quotes WHERE service_request_id = $1',
    [originalRequest.body.serviceRequest.id],
  );
  expect(stored.rows[0].count).toBe(0);
});

test('admin removal waits when a new Request already holds the Service row', async () => {
  const service = await createService(provider, 'Concurrent Creation Boundary');
  const originalLock = marketplaceRepository.lockServiceById;
  let releaseCreation;
  const releasePromise = new Promise((resolve) => { releaseCreation = resolve; });
  let signalLocked;
  const lockedPromise = new Promise((resolve) => { signalLocked = resolve; });
  let paused = false;
  const lockSpy = jest.spyOn(marketplaceRepository, 'lockServiceById')
    .mockImplementation(async (client, serviceId) => {
      const locked = await originalLock(client, serviceId);
      if (serviceId === service.id && !paused) {
        paused = true;
        const pid = (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        signalLocked(pid);
        await releasePromise;
      }
      return locked;
    });
  let creationPromise;
  let removalPromise;
  let lockedTimeout;

  try {
    creationPromise = request(app)
      .post('/api/v1/service-requests')
      .set(bearer(customer))
      .send(targetedRequestBody(service))
      .then((response) => response);
    const creatorPid = await Promise.race([
      lockedPromise,
      new Promise((_, reject) => {
        lockedTimeout = setTimeout(
          () => reject(new Error('Request did not lock its Service row.')),
          3000,
        );
      }),
    ]);
    clearTimeout(lockedTimeout);

    removalPromise = removeService(service.id).then((response) => response);
    expect(await waitForBlockedBy(creatorPid)).toBe(true);

    releaseCreation();
    const creation = await creationPromise;
    expect(creation.status).toBe(201);
    const removal = await removalPromise;
    expect(removal.status).toBe(200);
    expect(removal.body.service.status).toBe('inactive');

    const stored = await getPool().query(
      'SELECT service_id FROM service_requests WHERE id = $1',
      [creation.body.serviceRequest.id],
    );
    expect(stored.rows[0].service_id).toBe(service.id);
  } finally {
    clearTimeout(lockedTimeout);
    releaseCreation();
    if (creationPromise) await creationPromise.catch(() => {});
    if (removalPromise) await removalPromise.catch(() => {});
    lockSpy.mockRestore();
  }
});
