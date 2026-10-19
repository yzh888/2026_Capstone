const request = require('supertest');
const {
  dropTestSchema,
  installTestSchema,
} = require('./helpers/test-schema');
const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');
const { createTokenPair } = require('../src/services/token.service');

jest.setTimeout(60_000);

const basePath = '/api/v1/admin/analytics';
const dayMilliseconds = 24 * 60 * 60 * 1000;

let admin;
let customer;
let dualRole;
let providerId;
let locationId;
let todayStart;
let start7;
let start30;
let start90;

async function createActor(name, roles) {
  const database = getPool();
  const result = await database.query(
    `INSERT INTO users (email, display_name)
     VALUES ($1, $2) RETURNING id`,
    [`analytics-${name.toLowerCase().replaceAll(' ', '-')}@example.test`, name],
  );
  const id = result.rows[0].id;

  await database.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE code = ANY($2::text[])`,
    [id, roles],
  );

  return {
    id,
    accessToken: createTokenPair({ id, roles }).response.accessToken,
  };
}

function bearer(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

async function createProvider(owner, name, verificationStatus) {
  const result = await getPool().query(
    `INSERT INTO providers (user_id, business_name, verification_status)
     VALUES ($1, $2, $3) RETURNING id`,
    [owner.id, name, verificationStatus],
  );
  return result.rows[0].id;
}

async function createBooking(createdAt, status = 'pending') {
  const database = getPool();
  const serviceRequest = await database.query(
    `INSERT INTO service_requests
       (customer_id, location_id, raw_query, currency, created_at)
     VALUES ($1, $2, 'Analytics booking fixture', 'AUD', $3)
     RETURNING id`,
    [customer.id, locationId, createdAt],
  );
  const quote = await database.query(
    `INSERT INTO quotes
       (service_request_id, provider_id, amount_minor, currency, status, created_at)
     VALUES ($1, $2, 10000, 'AUD', 'accepted', $3)
     RETURNING id`,
    [serviceRequest.rows[0].id, providerId, createdAt],
  );
  const startsAt = new Date(Date.now() + dayMilliseconds);
  const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);

  await database.query(
    `INSERT INTO bookings
       (customer_id, provider_id, service_request_id, quote_id,
        location_id, starts_at, ends_at, agreed_price_minor,
        currency, status, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 10000, 'AUD', $8, $9)`,
    [
      customer.id,
      providerId,
      serviceRequest.rows[0].id,
      quote.rows[0].id,
      locationId,
      startsAt,
      endsAt,
      status,
      createdAt,
    ],
  );
}

beforeAll(async () => {
  await installTestSchema();

  admin = await createActor('Analytics Admin', ['customer', 'admin']);
  customer = await createActor('Analytics Customer', ['customer']);
  dualRole = await createActor('Analytics Dual Role', ['customer', 'provider']);
  const providerOnly = await createActor('Analytics Provider Only', ['provider']);
  const secondProviderOnly = await createActor('Analytics Second Provider', ['provider']);

  providerId = await createProvider(dualRole, 'Verified Services', 'verified');
  const pendingProviderId = await createProvider(
    providerOnly,
    'Pending Services',
    'pending',
  );
  await createProvider(secondProviderOnly, 'Another Pending Provider', 'pending');
  await getPool().query(
    'INSERT INTO provider_verification_submissions (provider_id) VALUES ($1)',
    [pendingProviderId],
  );

  await getPool().query(
    `INSERT INTO feedback
       (user_id, type, subject, description, status, handled_by)
     VALUES
       ($1, 'complaint', 'Pending issue', 'Details', 'pending', NULL),
       ($1, 'suggestion', 'In progress issue', 'Details', 'in_progress', $2),
       ($1, 'other', 'Resolved issue', 'Details', 'resolved', $2)`,
    [customer.id, admin.id],
  );

  const location = await getPool().query(
    "INSERT INTO locations (country_code, city) VALUES ('AU', 'Sydney') RETURNING id",
  );
  locationId = location.rows[0].id;

  const now = new Date();
  const todayStartMilliseconds = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  todayStart = new Date(todayStartMilliseconds);
  start7 = new Date(todayStartMilliseconds - 6 * dayMilliseconds);
  start30 = new Date(todayStartMilliseconds - 29 * dayMilliseconds);
  start90 = new Date(todayStartMilliseconds - 89 * dayMilliseconds);

  await createBooking(start7, 'cancelled');
  await createBooking(new Date(start7.getTime() - 1));
  await createBooking(start30);
  await createBooking(new Date(start30.getTime() - 1));
  await createBooking(new Date());
});

afterAll(async () => {
  await closePool();
  await dropTestSchema();
});

test('overview counts each source accurately and applies days only to bookings', async () => {
  for (const [query, days, startAt, totalBookings] of [
    ['', 30, start30, 4],
    ['?days=7', 7, start7, 2],
    ['?days=90', 90, start90, 5],
  ]) {
    const response = await request(app)
      .get(`${basePath}/overview${query}`)
      .set(bearer(admin));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      period: {
        days,
        startAt: startAt.toISOString(),
        endAtExclusive: new Date(
          todayStart.getTime() + dayMilliseconds,
        ).toISOString(),
      },
      totalCustomers: 3,
      totalProviders: 3,
      verifiedProviders: 1,
      totalBookings,
      pendingVerifications: 1,
      unresolvedFeedback: 2,
    });
  }
});

test('booking trend uses UTC days, includes cancelled rows, and fills empty dates', async () => {
  for (const [days, startAt, total] of [
    [7, start7, 2],
    [30, start30, 4],
    [90, start90, 5],
  ]) {
    const response = await request(app)
      .get(`${basePath}/bookings?days=${days}`)
      .set(bearer(admin));

    expect(response.status).toBe(200);
    expect(response.body.period.days).toBe(days);
    expect(response.body.trend).toHaveLength(days);
    expect(response.body.trend[0].date).toBe(startAt.toISOString().slice(0, 10));
    expect(response.body.trend.at(-1).date).toBe(todayStart.toISOString().slice(0, 10));
    expect(response.body.trend[0].count).toBe(days === 90 ? 0 : 1);
    expect(response.body.trend.at(-1).count).toBe(1);
    expect(response.body.trend.reduce((sum, item) => sum + item.count, 0)).toBe(total);
  }

  const sevenDays = await request(app)
    .get(`${basePath}/bookings?days=7`)
    .set(bearer(admin));
  expect(sevenDays.body.trend.slice(1, -1).every((item) => item.count === 0))
    .toBe(true);
});

test('rejects unsupported or extra query parameters', async () => {
  for (const query of [
    '?days=8',
    '?days=07',
    '?days=7&days=30',
    '?days=30&extra=value',
  ]) {
    for (const path of ['overview', 'bookings']) {
      const response = await request(app)
        .get(`${basePath}/${path}${query}`)
        .set(bearer(admin));
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  }
});

test('requires a current, active administrator for both endpoints', async () => {
  for (const path of ['overview', 'bookings']) {
    const anonymous = await request(app).get(`${basePath}/${path}`);
    expect(anonymous.status).toBe(401);

    const nonAdmin = await request(app)
      .get(`${basePath}/${path}`)
      .set(bearer(customer));
    expect(nonAdmin.status).toBe(403);
  }

  const database = getPool();
  await database.query(
    `DELETE FROM user_roles
     WHERE user_id = $1
       AND role_id = (SELECT id FROM roles WHERE code = 'admin')`,
    [admin.id],
  );
  try {
    const revoked = await request(app)
      .get(`${basePath}/overview`)
      .set(bearer(admin));
    expect(revoked.status).toBe(403);
  } finally {
    await database.query(
      `INSERT INTO user_roles (user_id, role_id)
       SELECT $1, id FROM roles WHERE code = 'admin'`,
      [admin.id],
    );
  }

  await database.query(
    "UPDATE users SET account_status = 'suspended' WHERE id = $1",
    [admin.id],
  );
  try {
    const suspended = await request(app)
      .get(`${basePath}/bookings`)
      .set(bearer(admin));
    expect(suspended.status).toBe(401);
  } finally {
    await database.query(
      "UPDATE users SET account_status = 'active' WHERE id = $1",
      [admin.id],
    );
  }
});
