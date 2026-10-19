const request = require('supertest');
const {
  dropTestSchema,
  installTestSchema,
} = require('./helpers/test-schema');

jest.mock('../src/services/google.service', () => ({
  buildAuthorizationUrl: jest.fn(() => 'https://accounts.google.com/o/oauth2/v2/auth'),
  createState: jest.fn(() => 'test-oauth-state'),
  exchangeCodeForProfile: jest.fn(),
  verifyGoogleIdToken: jest.fn(),
}));

const googleService = require('../src/services/google.service');
const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');
const authRepository = require('../src/repositories/auth.repository');

jest.setTimeout(60_000);

const password = 'Admin-Customer-Test-Password-42';
const basePath = '/api/v1/admin/customers';

let actorNumber = 0;
let admin;
let firstCustomer;
let secondCustomer;
let dualRoleCustomer;

function bearer(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

async function registerActor(name) {
  actorNumber += 1;
  const email = `admin-customer-${actorNumber}@example.test`;

  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({ name, email, password });

  expect(response.status).toBe(201);

  return {
    id: response.body.user.id,
    email,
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

function setStatus(customerId, accountStatus) {
  return request(app)
    .patch(`${basePath}/${customerId}/status`)
    .set(bearer(admin))
    .send({ accountStatus });
}

async function authVersion(userId) {
  const result = await getPool().query(
    'SELECT auth_version FROM users WHERE id = $1',
    [userId],
  );
  return result.rows[0].auth_version;
}

beforeAll(async () => {
  await installTestSchema();

  admin = await registerActor('Admin Candidate');
  await getPool().query(
    `
      INSERT INTO user_roles (user_id, role_id)
      SELECT $1, id FROM roles WHERE code = 'admin'
    `,
    [admin.id],
  );
  admin = await refreshActor(admin);

  firstCustomer = await registerActor('Alex Chen');
  secondCustomer = await registerActor('Sarah Lee');
  dualRoleCustomer = await registerActor('James Wu');

  const provider = await request(app)
    .post('/api/v1/providers')
    .set(bearer(dualRoleCustomer))
    .send({ businessName: 'James Services' });
  expect(provider.status).toBe(201);

  dualRoleCustomer = await refreshActor(dualRoleCustomer);
});

afterAll(async () => {
  await closePool();
  await dropTestSchema();
});

test('only an administrator can access Customer Management', async () => {
  const anonymous = await request(app).get(basePath);
  expect(anonymous.status).toBe(401);
  expect(anonymous.body.error.code).toBe('AUTHENTICATION_REQUIRED');

  const customer = await request(app)
    .get(basePath)
    .set(bearer(firstCustomer));
  expect(customer.status).toBe(403);
  expect(customer.body.error.code).toBe('FORBIDDEN');

  const provider = await request(app)
    .patch(`${basePath}/${firstCustomer.id}/status`)
    .set(bearer(dualRoleCustomer))
    .send({ accountStatus: 'suspended' });
  expect(provider.status).toBe(403);
  expect(provider.body.error.code).toBe('FORBIDDEN');
});

test('lists, paginates and searches Customers using safe fields', async () => {
  const firstPage = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ page: 1, limit: 2 });

  const secondPage = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ page: 2, limit: 2 });

  expect(firstPage.status).toBe(200);
  expect(secondPage.status).toBe(200);
  expect(firstPage.body.pagination).toEqual({
    page: 1,
    limit: 2,
    total: 3,
    totalPages: 2,
  });
  expect(firstPage.body.customers).toHaveLength(2);
  expect(secondPage.body.customers).toHaveLength(1);

  const allIds = [
    ...firstPage.body.customers,
    ...secondPage.body.customers,
  ].map((customer) => customer.id);
  expect(new Set(allIds).size).toBe(3);
  expect(allIds).not.toContain(admin.id);
  expect(allIds).toContain(dualRoleCustomer.id);

  for (const customer of [
    ...firstPage.body.customers,
    ...secondPage.body.customers,
  ]) {
    expect(Object.keys(customer).sort()).toEqual([
      'accountStatus',
      'createdAt',
      'displayName',
      'id',
      'roles',
    ]);
  }

  const byEmail = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ q: ` ${firstCustomer.email.toUpperCase()} ` });
  expect(byEmail.status).toBe(200);
  expect(byEmail.body.customers.map((customer) => customer.id)).toEqual([
    firstCustomer.id,
  ]);

  const active = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ status: 'active' });
  expect(active.status).toBe(200);
  expect(active.body.pagination.total).toBe(3);

  const literalPercent = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ q: '%' });
  expect(literalPercent.status).toBe(200);
  expect(literalPercent.body.customers).toEqual([]);
});

test('returns limited management details and hides admin accounts', async () => {
  const response = await request(app)
    .get(`${basePath}/${dualRoleCustomer.id}`)
    .set(bearer(admin));

  expect(response.status).toBe(200);
  expect(Object.keys(response.body.customer).sort()).toEqual([
    'accountStatus',
    'createdAt',
    'displayName',
    'email',
    'id',
    'roles',
    'updatedAt',
  ]);
  expect(response.body.customer.roles).toEqual(['customer', 'provider']);

  const adminTarget = await request(app)
    .get(`${basePath}/${admin.id}`)
    .set(bearer(admin));
  expect(adminTarget.status).toBe(404);
  expect(adminTarget.body.error.code).toBe('CUSTOMER_NOT_FOUND');
});

test('suspension revokes sessions; restoration requires a new login', async () => {
  const oldAccessToken = dualRoleCustomer.accessToken;
  const oldRefreshToken = dualRoleCustomer.refreshToken;
  const versionBefore = await authVersion(dualRoleCustomer.id);

  const suspended = await setStatus(dualRoleCustomer.id, 'suspended');
  expect(suspended.status).toBe(200);
  expect(suspended.body.customer.accountStatus).toBe('suspended');
  expect(await authVersion(dualRoleCustomer.id)).toBe(versionBefore + 1);

  const oldCustomerAccess = await request(app)
    .get('/api/v1/users/me')
    .set('Authorization', `Bearer ${oldAccessToken}`);
  expect(oldCustomerAccess.status).toBe(401);
  expect(oldCustomerAccess.body.error.code).toBe('ACCOUNT_NOT_AVAILABLE');

  const oldProviderAccess = await request(app)
    .get('/api/v1/providers/me')
    .set('Authorization', `Bearer ${oldAccessToken}`);
  expect(oldProviderAccess.status).toBe(401);

  const oldRefresh = await request(app)
    .post('/api/v1/auth/refresh')
    .send({ refreshToken: oldRefreshToken });
  expect(oldRefresh.status).toBe(401);
  expect(oldRefresh.body.error.code).toBe('INVALID_REFRESH_TOKEN');

  const suspendedLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: dualRoleCustomer.email, password });
  expect(suspendedLogin.status).toBe(401);

  const repeatedRevoke = jest.spyOn(authRepository, 'revokeRefreshTokensForUser');
  try {
    const suspendedAgain = await setStatus(dualRoleCustomer.id, 'suspended');
    expect(suspendedAgain.status).toBe(200);
    expect(suspendedAgain.body.customer.accountStatus).toBe('suspended');
    expect(await authVersion(dualRoleCustomer.id)).toBe(versionBefore + 1);
    expect(repeatedRevoke).not.toHaveBeenCalled();
  } finally {
    repeatedRevoke.mockRestore();
  }

  const restored = await setStatus(dualRoleCustomer.id, 'active');
  expect(restored.status).toBe(200);
  expect(restored.body.customer.accountStatus).toBe('active');
  expect(await authVersion(dualRoleCustomer.id)).toBe(versionBefore + 1);

  const oldAccessAfterRestore = await request(app)
    .get('/api/v1/users/me')
    .set('Authorization', `Bearer ${oldAccessToken}`);
  expect(oldAccessAfterRestore.status).toBe(401);

  const oldRefreshAfterRestore = await request(app)
    .post('/api/v1/auth/refresh')
    .send({ refreshToken: oldRefreshToken });
  expect(oldRefreshAfterRestore.status).toBe(401);

  const newLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: dualRoleCustomer.email, password });
  expect(newLogin.status).toBe(200);
  expect(newLogin.body.user.roles).toEqual(['customer', 'provider']);

  const providerAfterRestore = await request(app)
    .get('/api/v1/providers/me')
    .set('Authorization', `Bearer ${newLogin.body.tokens.accessToken}`);
  expect(providerAfterRestore.status).toBe(200);

  const restoredAgain = await setStatus(dualRoleCustomer.id, 'active');
  expect(restoredAgain.status).toBe(200);
  expect(await authVersion(dualRoleCustomer.id)).toBe(versionBefore + 1);
});

test('concurrent suspension requests apply one transition and revoke once', async () => {
  const target = await registerActor('Concurrent Customer');
  const versionBefore = await authVersion(target.id);
  const revoke = jest.spyOn(authRepository, 'revokeRefreshTokensForUser');

  try {
    const responses = await Promise.all([
      setStatus(target.id, 'suspended'),
      setStatus(target.id, 'suspended'),
    ]);

    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(responses.map((response) => response.body.customer.accountStatus))
      .toEqual(['suspended', 'suspended']);
    expect(await authVersion(target.id)).toBe(versionBefore + 1);
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledWith(expect.anything(), target.id);
  } finally {
    revoke.mockRestore();
  }
});

test('rejects invalid requests and unsupported account transitions', async () => {
  const invalidQuery = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ limit: 101 });
  expect(invalidQuery.status).toBe(400);

  const invalidId = await request(app)
    .get(`${basePath}/not-a-uuid`)
    .set(bearer(admin));
  expect(invalidId.status).toBe(400);

  const invalidBody = await request(app)
    .patch(`${basePath}/${firstCustomer.id}/status`)
    .set(bearer(admin))
    .send({ accountStatus: 'closed', reason: 'Not supported in V1' });
  expect(invalidBody.status).toBe(400);

  await getPool().query(
    "UPDATE users SET account_status = 'pending' WHERE id = $1",
    [firstCustomer.id],
  );
  await getPool().query(
    "UPDATE users SET account_status = 'closed' WHERE id = $1",
    [secondCustomer.id],
  );

  for (const customer of [firstCustomer, secondCustomer]) {
    const response = await setStatus(customer.id, 'active');
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  }

  const pending = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ status: 'pending' });
  expect(pending.status).toBe(200);
  expect(pending.body.customers.map((customer) => customer.id)).toContain(
    firstCustomer.id,
  );

  const closed = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ status: 'closed' });
  expect(closed.status).toBe(200);
  expect(closed.body.customers.map((customer) => customer.id)).toContain(
    secondCustomer.id,
  );
});

test('suspension blocks Booking and Review operations without changing history', async () => {
  const target = await registerActor('History Customer');
  const database = getPool();

  const providerResult = await database.query(
    'SELECT id FROM providers WHERE user_id = $1',
    [dualRoleCustomer.id],
  );
  expect(providerResult.rowCount).toBe(1);
  const providerId = providerResult.rows[0].id;

  const location = await database.query(
    "INSERT INTO locations (country_code, city) VALUES ('AU', 'Sydney') RETURNING id",
  );
  const locationId = location.rows[0].id;

  const serviceRequest = await database.query(
    `INSERT INTO service_requests (customer_id, location_id, raw_query)
     VALUES ($1, $2, 'Repair a kitchen tap') RETURNING id`,
    [target.id, locationId],
  );
  const serviceRequestId = serviceRequest.rows[0].id;

  const quote = await database.query(
    `INSERT INTO quotes (service_request_id, provider_id, amount_minor, currency, status)
     VALUES ($1, $2, 12000, 'AUD', 'accepted') RETURNING id`,
    [serviceRequestId, providerId],
  );

  const booking = await database.query(
    `INSERT INTO bookings
       (customer_id, provider_id, service_request_id, quote_id, location_id,
        starts_at, ends_at, agreed_price_minor, currency, status)
     VALUES ($1, $2, $3, $4, $5,
             NOW() - INTERVAL '3 hours', NOW() - INTERVAL '2 hours',
             12000, 'AUD', 'completed')
     RETURNING id`,
    [target.id, providerId, serviceRequestId, quote.rows[0].id, locationId],
  );
  const bookingId = booking.rows[0].id;

  await database.query(
    `INSERT INTO reviews
       (booking_id, customer_id, provider_id, overall_rating, review_text,
        service_quality_rating, communication_rating,
        price_satisfaction_rating, punctuality_rating)
     VALUES ($1, $2, $3, 5, 'Historical review', 5, 5, 4, 5)`,
    [bookingId, target.id, providerId],
  );

  async function historySnapshot() {
    const [bookings, reviews, provider] = await Promise.all([
      database.query(
        `SELECT id, customer_id, provider_id, status, agreed_price_minor
         FROM bookings WHERE customer_id = $1 ORDER BY id`,
        [target.id],
      ),
      database.query(
        `SELECT id, booking_id, customer_id, provider_id,
                overall_rating, review_text
         FROM reviews WHERE customer_id = $1 ORDER BY id`,
        [target.id],
      ),
      database.query(
        'SELECT verification_status FROM providers WHERE id = $1',
        [providerId],
      ),
    ]);

    return {
      bookings: bookings.rows,
      reviews: reviews.rows,
      providerVerificationStatus: provider.rows[0].verification_status,
    };
  }

  const before = await historySnapshot();
  expect(before.bookings).toHaveLength(1);
  expect(before.reviews).toHaveLength(1);

  const suspended = await setStatus(target.id, 'suspended');
  expect(suspended.status).toBe(200);

  const bookingAttempt = await request(app)
    .patch(`/api/v1/bookings/${bookingId}`)
    .set(bearer(target))
    .send({ status: 'cancelled' });
  expect(bookingAttempt.status).toBe(401);
  expect(bookingAttempt.body.error.code).toBe('ACCOUNT_NOT_AVAILABLE');

  const reviewAttempt = await request(app)
    .post(`/api/v1/bookings/${bookingId}/reviews`)
    .set(bearer(target))
    .send({
      overallRating: 5,
      serviceQualityRating: 5,
      communicationRating: 5,
      priceSatisfactionRating: 4,
      punctualityRating: 5,
      reviewText: 'Another review',
    });
  expect(reviewAttempt.status).toBe(401);
  expect(reviewAttempt.body.error.code).toBe('ACCOUNT_NOT_AVAILABLE');

  expect(await historySnapshot()).toEqual(before);
});

test('a suspended Customer cannot sign in through an existing Google account', async () => {
  const profile = {
    providerUserId: 'admin-customer-google-sub',
    email: 'admin-customer-google@example.test',
    displayName: 'Google Customer',
  };
  // The validator requires at least 100 characters; verification is mocked.
  const idToken = 'g'.repeat(120);

  function signInWithGoogle() {
    googleService.verifyGoogleIdToken.mockResolvedValueOnce(profile);
    return request(app)
      .post('/api/v1/auth/google/mobile')
      .send({ idToken });
  }

  const initialLogin = await signInWithGoogle();
  expect(initialLogin.status).toBe(200);
  expect(initialLogin.body.isNewUser).toBe(true);

  const suspended = await setStatus(initialLogin.body.user.id, 'suspended');
  expect(suspended.status).toBe(200);

  const blockedLogin = await signInWithGoogle();
  expect(blockedLogin.status).toBe(403);
  expect(blockedLogin.body.error.code).toBe('ACCOUNT_NOT_AVAILABLE');

  const restored = await setStatus(initialLogin.body.user.id, 'active');
  expect(restored.status).toBe(200);

  const newLogin = await signInWithGoogle();
  expect(newLogin.status).toBe(200);
  expect(newLogin.body.isNewUser).toBe(false);

  const oldAccess = await request(app)
    .get('/api/v1/users/me')
    .set('Authorization', `Bearer ${initialLogin.body.tokens.accessToken}`);
  expect(oldAccess.status).toBe(401);

  const newAccess = await request(app)
    .get('/api/v1/users/me')
    .set('Authorization', `Bearer ${newLogin.body.tokens.accessToken}`);
  expect(newAccess.status).toBe(200);
});

test('removing an administrator role rejects the administrator’s existing token', async () => {
  let candidate = await registerActor('Revoked Admin');

  await getPool().query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE code = 'admin'`,
    [candidate.id],
  );
  candidate = await refreshActor(candidate);

  await getPool().query(
    `DELETE FROM user_roles
     WHERE user_id = $1
       AND role_id = (SELECT id FROM roles WHERE code = 'admin')`,
    [candidate.id],
  );

  const list = await request(app).get(basePath).set(bearer(candidate));
  expect(list.status).toBe(403);
  expect(list.body.error.code).toBe('FORBIDDEN');

  const update = await request(app)
    .patch(`${basePath}/${dualRoleCustomer.id}/status`)
    .set(bearer(candidate))
    .send({ accountStatus: 'suspended' });
  expect(update.status).toBe(403);
  expect(update.body.error.code).toBe('FORBIDDEN');
});