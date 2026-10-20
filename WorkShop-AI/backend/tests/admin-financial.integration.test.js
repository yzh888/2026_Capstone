const crypto = require('node:crypto');
const request = require('supertest');
const { dropTestSchema, installTestSchema } = require('./helpers/test-schema');
const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');
const { createTokenPair } = require('../src/services/token.service');

jest.setTimeout(120_000);

const basePath = '/api/v1/admin/financial';
const dayMilliseconds = 24 * 60 * 60 * 1000;
const largeAmountMinor = '9007199254740993';

let admin;
let customer;
let customerWithoutPayments;
let provider;
let providerId;
let locationId;
let bookingId;
let todayStart;
let start7;
let start30;
let start90;
let endAt;

async function createActor(name, roles) {
  const result = await getPool().query(
    'INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id',
    [`financial-${name.toLowerCase()}@example.test`, name],
  );
  const id = result.rows[0].id;
  await getPool().query(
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

async function createBooking(currency, amountMinor, createdAt) {
  const database = getPool();
  const serviceRequest = await database.query(
    `INSERT INTO service_requests
       (customer_id, location_id, raw_query, currency, created_at)
     VALUES ($1, $2, 'Financial reporting fixture', $3, $4)
     RETURNING id`,
    [customer.id, locationId, currency, createdAt],
  );
  const quote = await database.query(
    `INSERT INTO quotes
       (service_request_id, provider_id, amount_minor, currency, status, created_at)
     VALUES ($1, $2, $3, $4, 'accepted', $5)
     RETURNING id`,
    [serviceRequest.rows[0].id, providerId, amountMinor, currency, createdAt],
  );
  const startsAt = new Date(Date.now() + 2 * dayMilliseconds);
  const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
  const booking = await database.query(
    `INSERT INTO bookings
       (customer_id, provider_id, service_request_id, quote_id,
        location_id, starts_at, ends_at, agreed_price_minor,
        currency, status, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'confirmed', $10)
     RETURNING id`,
    [
      customer.id,
      providerId,
      serviceRequest.rows[0].id,
      quote.rows[0].id,
      locationId,
      startsAt,
      endsAt,
      amountMinor,
      currency,
      createdAt,
    ],
  );
  return booking.rows[0].id;
}

async function createPayment({
  amountMinor,
  createdAt,
  currency = 'AUD',
  processor = 'stripe',
  status = 'succeeded',
}) {
  const paymentBookingId = await createBooking(currency, amountMinor, createdAt);
  const paidAt = ['succeeded', 'refunded'].includes(status)
    ? new Date(createdAt.getTime() + 1000)
    : null;
  const externalPaymentId = processor === 'stripe'
    ? `pi_test_${crypto.randomUUID().replaceAll('-', '')}`
    : null;
  await getPool().query(
    `INSERT INTO payments
       (booking_id, payer_id, processor, external_payment_id, amount_minor,
        currency, status, paid_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      paymentBookingId,
      customer.id,
      processor,
      externalPaymentId,
      amountMinor,
      currency,
      status,
      paidAt,
      createdAt,
    ],
  );
  return paymentBookingId;
}

beforeAll(async () => {
  await installTestSchema();
  admin = await createActor('Admin', ['admin']);
  customer = await createActor('Customer', ['customer']);
  customerWithoutPayments = await createActor('EmptyCustomer', ['customer']);
  provider = await createActor('Provider', ['provider']);
  const providerResult = await getPool().query(
    `INSERT INTO providers (user_id, business_name, verification_status)
     VALUES ($1, 'Financial fixture provider', 'verified') RETURNING id`,
    [provider.id],
  );
  providerId = providerResult.rows[0].id;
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
  endAt = new Date(todayStartMilliseconds + dayMilliseconds);

  bookingId = await createPayment({
    amountMinor: '100',
    createdAt: start7,
    processor: 'workshop_ai_mock',
  });
  // This row is paid after the 7-day start but created just before it.
  await createPayment({ amountMinor: '200', createdAt: new Date(start7.getTime() - 1) });
  await createPayment({ amountMinor: '300', createdAt: start30 });
  await createPayment({ amountMinor: '400', createdAt: new Date(start30.getTime() - 1) });
  await createPayment({ amountMinor: '500', createdAt: start90 });
  await createPayment({ amountMinor: '600', createdAt: new Date(start90.getTime() - 1) });
  await createPayment({ amountMinor: '700', createdAt: endAt });
  await createPayment({ amountMinor: '110', createdAt: new Date(todayStartMilliseconds - 1) });
  await createPayment({ amountMinor: '220', createdAt: todayStart });
  await createPayment({
    amountMinor: largeAmountMinor,
    createdAt: new Date(todayStartMilliseconds + 2),
  });

  for (const status of ['pending', 'authorized', 'failed', 'refunded', 'cancelled']) {
    await createPayment({ amountMinor: '1000', createdAt: todayStart, status });
  }
  await createPayment({ amountMinor: '900', createdAt: todayStart, currency: 'USD' });
  await createPayment({ amountMinor: '800', createdAt: todayStart, currency: 'TRY' });
});

afterAll(async () => {
  await closePool();
  await dropTestSchema();
});

test('summary separates currencies, statuses, and exact minor-unit amounts', async () => {
  const response = await request(app)
    .get(`${basePath}/summary?currency=aud`)
    .set(bearer(admin));

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    currency: 'AUD',
    period: {
      days: 30,
      startAt: start30.toISOString(),
      endAtExclusive: endAt.toISOString(),
    },
    succeededAmountMinor: (BigInt(largeAmountMinor) + 930n).toString(),
    succeededCount: 6,
    statusCounts: {
      pending: 1,
      authorized: 1,
      succeeded: 6,
      failed: 1,
      refunded: 1,
      cancelled: 1,
    },
  });
  expect(JSON.stringify(response.body)).not.toMatch(/payerId|externalPaymentId|clientSecret|accessToken/);

  for (const [currency, amount] of [['USD', '900'], ['TRY', '800']]) {
    const separate = await request(app)
      .get(`${basePath}/summary?currency=${currency}`)
      .set(bearer(admin));
    expect(separate.status).toBe(200);
    expect(separate.body.succeededAmountMinor).toBe(amount);
    expect(separate.body.succeededCount).toBe(1);
  }
});

test('7, 30, and 90 days use inclusive start and exclusive end UTC boundaries', async () => {
  for (const [days, startAt, count, addedAmount] of [
    [7, start7, 4, 430n],
    [30, start30, 6, 930n],
    [90, start90, 8, 1830n],
  ]) {
    const response = await request(app)
      .get(`${basePath}/summary?days=${days}&currency=AUD`)
      .set(bearer(admin));
    expect(response.status).toBe(200);
    expect(response.body.period).toEqual({
      days,
      startAt: startAt.toISOString(),
      endAtExclusive: endAt.toISOString(),
    });
    expect(response.body.succeededCount).toBe(count);
    expect(response.body.succeededAmountMinor)
      .toBe((BigInt(largeAmountMinor) + addedAmount).toString());
  }
});

test('trend groups by UTC creation date and fills missing dates with exact zero', async () => {
  const response = await request(app)
    .get(`${basePath}/trend?days=7&currency=AUD`)
    .set(bearer(admin));

  expect(response.status).toBe(200);
  expect(response.body.currency).toBe('AUD');
  expect(response.body.trend).toHaveLength(7);
  expect(response.body.trend[0]).toEqual({
    date: start7.toISOString().slice(0, 10),
    succeededAmountMinor: '100',
  });
  expect(response.body.trend.slice(1, -2).every((day) => day.succeededAmountMinor === '0'))
    .toBe(true);
  expect(response.body.trend.at(-2)).toEqual({
    date: new Date(todayStart.getTime() - dayMilliseconds).toISOString().slice(0, 10),
    succeededAmountMinor: '110',
  });
  expect(response.body.trend.at(-1)).toEqual({
    date: todayStart.toISOString().slice(0, 10),
    succeededAmountMinor: (BigInt(largeAmountMinor) + 220n).toString(),
  });
  expect(response.body.trend.reduce(
    (total, day) => total + BigInt(day.succeededAmountMinor),
    0n,
  ).toString()).toBe((BigInt(largeAmountMinor) + 430n).toString());

  for (const [days, startAt, addedAmount] of [
    [30, start30, 930n],
    [90, start90, 1830n],
  ]) {
    const longer = await request(app)
      .get(`${basePath}/trend?days=${days}&currency=AUD`)
      .set(bearer(admin));
    expect(longer.status).toBe(200);
    expect(longer.body.trend).toHaveLength(days);
    expect(longer.body.trend[0].date).toBe(startAt.toISOString().slice(0, 10));
    expect(longer.body.trend.reduce(
      (total, day) => total + BigInt(day.succeededAmountMinor),
      0n,
    ).toString()).toBe((BigInt(largeAmountMinor) + addedAmount).toString());
  }
});

test('an unused currency returns explicit zeros', async () => {
  const summary = await request(app)
    .get(`${basePath}/summary?currency=NZD`)
    .set(bearer(admin));
  const trend = await request(app)
    .get(`${basePath}/trend?currency=NZD`)
    .set(bearer(admin));

  expect(summary.status).toBe(200);
  expect(summary.body.succeededAmountMinor).toBe('0');
  expect(summary.body.succeededCount).toBe(0);
  expect(Object.values(summary.body.statusCounts)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(trend.status).toBe(200);
  expect(trend.body.trend).toHaveLength(30);
  expect(trend.body.trend.every((day) => day.succeededAmountMinor === '0')).toBe(true);
});

test('query validation rejects missing currency, unsupported days, and extra fields', async () => {
  for (const query of [
    '',
    '?currency=AUD&days=8',
    '?currency=AUD&days=07',
    '?currency=AUD&days=7&days=30',
    '?currency=AUD&currency=USD',
    '?currency=AUD&extra=value',
  ]) {
    for (const path of ['summary', 'trend']) {
      const response = await request(app)
        .get(`${basePath}/${path}${query}`)
        .set(bearer(admin));
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  }
});

test('only a current active Admin can access either report', async () => {
  for (const path of ['summary', 'trend']) {
    const url = `${basePath}/${path}?currency=AUD`;
    expect((await request(app).get(url)).status).toBe(401);
    expect((await request(app).get(url).set(bearer(customer))).status).toBe(403);
    expect((await request(app).get(url).set(bearer(provider))).status).toBe(403);
  }

  await getPool().query(
    `DELETE FROM user_roles
     WHERE user_id = $1 AND role_id = (SELECT id FROM roles WHERE code = 'admin')`,
    [admin.id],
  );
  try {
    const revoked = await request(app)
      .get(`${basePath}/summary?currency=AUD`)
      .set(bearer(admin));
    expect(revoked.status).toBe(403);
  } finally {
    await getPool().query(
      `INSERT INTO user_roles (user_id, role_id)
       SELECT $1, id FROM roles WHERE code = 'admin'`,
      [admin.id],
    );
  }

  await getPool().query(
    "UPDATE users SET account_status = 'suspended' WHERE id = $1",
    [admin.id],
  );
  try {
    const suspended = await request(app)
      .get(`${basePath}/trend?currency=AUD`)
      .set(bearer(admin));
    expect(suspended.status).toBe(401);
  } finally {
    await getPool().query(
      "UPDATE users SET account_status = 'active' WHERE id = $1",
      [admin.id],
    );
  }
});

test('reporting leaves the existing Payment list and Booking details unchanged', async () => {
  const bookingUrl = `/api/v1/bookings/${bookingId}`;
  const before = await request(app).get(bookingUrl).set(bearer(customer));
  expect(before.status).toBe(200);

  const summary = await request(app)
    .get(`${basePath}/summary?currency=AUD`)
    .set(bearer(admin));
  const trend = await request(app)
    .get(`${basePath}/trend?currency=AUD`)
    .set(bearer(admin));
  expect(summary.status).toBe(200);
  expect(trend.status).toBe(200);

  const after = await request(app).get(bookingUrl).set(bearer(customer));
  expect(after.status).toBe(200);
  expect(after.body).toEqual(before.body);

  const payments = await request(app)
    .get('/api/v1/payments?page=1&limit=100')
    .set(bearer(admin));
  expect(payments.status).toBe(200);
  expect(payments.body.pagination.total).toBe(17);
  expect(payments.body.mode).toBe('payment_records');
  expect(new Set(payments.body.payments.map((payment) => payment.processor)))
    .toEqual(new Set(['workshop_ai_mock', 'stripe']));
  expect(payments.body.payments.find((payment) => payment.bookingId === bookingId).amountMinor)
    .toBe(100);

  const mockIndex = payments.body.payments.findIndex((payment) => payment.bookingId === bookingId);
  expect(mockIndex).toBeGreaterThanOrEqual(0);
  const mockPage = await request(app)
    .get(`/api/v1/payments?page=${mockIndex + 1}&limit=1`)
    .set(bearer(admin));
  expect(mockPage.status).toBe(200);
  expect(mockPage.body.payments).toHaveLength(1);
  expect(mockPage.body.payments[0].bookingId).toBe(bookingId);
  expect(mockPage.body.mode).toBe('mock_lifecycle_only');

  const emptyList = await request(app)
    .get('/api/v1/payments')
    .set(bearer(customerWithoutPayments));
  expect(emptyList.status).toBe(200);
  expect(emptyList.body.payments).toEqual([]);
  expect(emptyList.body.mode).toBe('payment_records');
});
