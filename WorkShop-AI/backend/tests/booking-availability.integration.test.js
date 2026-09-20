const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'booking-test-access-secret-32-characters-minimum-x';
process.env.JWT_REFRESH_SECRET = 'booking-test-refresh-secret-different-minimum-xx';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';
process.env.JWT_REFRESH_EXPIRES_IN = '7d';

const testSchema = `workshop_ai_booking_test_${process.pid}_${Date.now()}`.toLowerCase();
process.env.DB_SCHEMA = testSchema;

const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');

jest.setTimeout(60_000);

// Week 7 — Booking & Availability.
//
// providerOne publishes availability on Mondays 09:00–16:00 Australia/Sydney.
// providerTwo publishes nothing. All booking windows below are on Monday
// 2030-01-14 (or Thursday 2030-01-17 for the "wrong day" case), expressed
// in +11:00, which is Sydney daylight time in January.

let databaseClient;
let category;
let location;
let bookingA; // Monday 10:00–12:00, later cancelled
let bookingB; // Monday 12:00–14:00, adjacent to A
let bookingD; // Monday 09:00–10:00, pending, moved by SQL to collide with B

const actors = {};

function authorization(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

function getAdminDatabaseConfig() {
  const config = { ...getDatabaseConfig() };
  delete config.options;
  return config;
}

async function installTestSchema() {
  databaseClient = new Client(getAdminDatabaseConfig());
  await databaseClient.connect();
  await databaseClient.query(`CREATE SCHEMA "${testSchema}"`);
  await databaseClient.query(`SET search_path TO "${testSchema}", public`);

  const migrationDirectory = path.resolve(__dirname, '../database/migrations');
  const migrations = fs
    .readdirSync(migrationDirectory)
    .filter((filename) => /^\d{3}_[a-z0-9_]+\.sql$/.test(filename))
    .sort();
  for (const filename of migrations) {
    await databaseClient.query(fs.readFileSync(path.join(migrationDirectory, filename), 'utf8'));
  }
  await databaseClient.query(fs.readFileSync(
    path.resolve(__dirname, '../database/seeds/001_roles_and_categories.sql'),
    'utf8',
  ));
}

async function registerActor(key, name) {
  const password = `${name.replace(/\s/g, '-')}-Secure-Password-42`;
  const response = await request(app).post('/api/v1/auth/register').send({
    name,
    email: `${key}@booking.test`,
    password,
  });
  expect(response.status).toBe(201);
  actors[key] = {
    accessToken: response.body.tokens.accessToken,
    refreshToken: response.body.tokens.refreshToken,
    user: response.body.user,
  };
}

async function makeProvider(key, businessName) {
  const creation = await request(app)
    .post('/api/v1/providers')
    .set(authorization(actors[key]))
    .send({ businessName, experienceYears: 5 });
  expect(creation.status).toBe(201);
  actors[key].provider = creation.body.provider;

  const refresh = await request(app).post('/api/v1/auth/refresh').send({
    refreshToken: actors[key].refreshToken,
  });
  expect(refresh.status).toBe(200);
  actors[key].accessToken = refresh.body.tokens.accessToken;
  actors[key].refreshToken = refresh.body.tokens.refreshToken;
}

// request → quote → accept, so a booking can be created. Each booking needs
// its own request because a request only ever has one active booking.
async function createAcceptedQuote(providerKey) {
  const requestResponse = await request(app)
    .post('/api/v1/service-requests')
    .set(authorization(actors.customer))
    .send({
      rawQuery: 'Fix a faulty power point',
      categoryId: category.id,
      locationId: location.id,
      // Week 7: the request is addressed to the provider that will quote it.
      providerId: actors[providerKey].provider.id,
      currency: 'AUD',
      urgency: 'normal',
    });
  expect(requestResponse.status).toBe(201);
  const serviceRequest = requestResponse.body.serviceRequest;

  const quoteResponse = await request(app)
    .post(`/api/v1/service-requests/${serviceRequest.id}/quotes`)
    .set(authorization(actors[providerKey]))
    .send({ amountMinor: 12000, currency: 'AUD', message: 'Standard call-out.' });
  expect(quoteResponse.status).toBe(201);

  const accepted = await request(app)
    .patch(`/api/v1/quotes/${quoteResponse.body.quote.id}`)
    .set(authorization(actors.customer))
    .send({ status: 'accepted' });
  expect(accepted.status).toBe(200);
  return accepted.body.quote;
}

async function submitQuote(providerKey, quoteFields = {}) {
  const requestResponse = await request(app)
    .post('/api/v1/service-requests')
    .set(authorization(actors.customer))
    .send({
      rawQuery: 'Request for quote time validation',
      categoryId: category.id,
      locationId: location.id,
      providerId: actors[providerKey].provider.id,
      currency: 'AUD',
      urgency: 'normal',
    });

  expect(requestResponse.status).toBe(201);

  const quoteResponse = await request(app)
    .post(`/api/v1/service-requests/${requestResponse.body.serviceRequest.id}/quotes`)
    .set(authorization(actors[providerKey]))
    .send({
      amountMinor: 12000,
      currency: 'AUD',
      message: 'Quote with a proposed service window.',
      ...quoteFields,
    });

  return {
    serviceRequest: requestResponse.body.serviceRequest,
    response: quoteResponse,
  };
}

function book(quoteId, startsAt, endsAt) {
  return request(app)
    .post('/api/v1/bookings')
    .set(authorization(actors.customer))
    .send({ quoteId, locationId: location.id, startsAt, endsAt });
}

async function requestStatus(requestId) {
  return (await databaseClient.query('SELECT status FROM service_requests WHERE id = $1', [requestId]))
    .rows[0].status;
}

beforeAll(async () => {
  await installTestSchema();
  category = (await databaseClient.query(
    `SELECT id FROM categories WHERE slug = 'electrician'`,
  )).rows[0];

  await registerActor('customer', 'Booking Customer');
  await registerActor('providerOne', 'Scheduled Provider');
  await registerActor('providerTwo', 'Unscheduled Provider');
  await makeProvider('providerOne', 'Scheduled Electrical');
  await makeProvider('providerTwo', 'Unscheduled Electrical');

  location = (await databaseClient.query(
    `
      INSERT INTO locations (country_code, city, district, address, latitude, longitude)
      VALUES ('AU', 'Sydney', 'Newtown', '1 King St', -33.8969, 151.1793)
      RETURNING id
    `,
  )).rows[0];

  // Monday 09:00–16:00 Sydney time for providerOne only.
  await databaseClient.query(
    `
      INSERT INTO availability (provider_id, day_of_week, start_time, end_time, timezone)
      VALUES ($1, 1, '09:00', '16:00', 'Australia/Sydney')
    `,
    [actors.providerOne.provider.id],
  );
});

afterAll(async () => {
  await closePool();
  if (databaseClient) {
    await databaseClient.query('SET search_path TO public');
    await databaseClient.query(`DROP SCHEMA IF EXISTS "${testSchema}" CASCADE`);
    await databaseClient.end();
  }
});

describe('Quote proposed-window validation', () => {
  test('accepts a quote inside the provider availability', async () => {
    const { response } = await submitQuote('providerOne', {
      proposedStartAt: '2030-01-14T13:00:00+11:00',
      proposedEndAt: '2030-01-14T14:00:00+11:00',
    });

    expect(response.status).toBe(201);
    expect(response.body.quote.proposedStartAt).toBeTruthy();
    expect(response.body.quote.proposedEndAt).toBeTruthy();
  });

  test('accepts a quote when the provider has no published availability', async () => {
    const proposedStartAt = '2030-01-16T10:00:00+11:00';
    const proposedEndAt = '2030-01-16T12:00:00+11:00';

    const { response } = await submitQuote('providerTwo', {
      proposedStartAt,
      proposedEndAt,
    });

    expect(response.status).toBe(201);
    expect(response.body.quote.providerId).toBe(actors.providerTwo.provider.id,);
    expect(new Date(response.body.quote.proposedStartAt).toISOString()).toBe(new Date(proposedStartAt).toISOString());
    expect(new Date(response.body.quote.proposedEndAt).toISOString()).toBe(new Date(proposedEndAt).toISOString());
  });

  test('rejects a quote outside the provider availability', async () => {
    const { response } = await submitQuote('providerOne', {
      proposedStartAt: '2030-01-17T10:00:00+11:00',
      proposedEndAt: '2030-01-17T12:00:00+11:00',
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('PROVIDER_UNAVAILABLE');
  });

  test('requires proposed start and end time together', async () => {
    const { response } = await submitQuote('providerOne', {
      proposedStartAt: '2030-01-14T13:00:00+11:00',
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('validates the merged time window when one end is updated', async () => {
    const { response: created } = await submitQuote('providerOne', {
      proposedStartAt: '2030-01-14T13:00:00+11:00',
      proposedEndAt: '2030-01-14T14:00:00+11:00',
    });

    expect(created.status).toBe(201);

    const validUpdate = await request(app)
      .patch(`/api/v1/quotes/${created.body.quote.id}`)
      .set(authorization(actors.providerOne))
      .send({
        proposedEndAt: '2030-01-14T15:00:00+11:00',
      });

    expect(validUpdate.status).toBe(200);

    const invalidUpdate = await request(app)
      .patch(`/api/v1/quotes/${created.body.quote.id}`)
      .set(authorization(actors.providerOne))
      .send({
        proposedEndAt: '2030-01-14T17:00:00+11:00',
      });

    expect(invalidUpdate.status).toBe(409);
    expect(invalidUpdate.body.error.code).toBe('PROVIDER_UNAVAILABLE');
  });

  test.each([
    [
      'the proposed end equals the start',
      '2030-01-14T13:00:00+11:00',
      '2030-01-14T13:00:00+11:00',
    ],
    [
      'the proposed end is earlier than the start',
      '2030-01-14T14:00:00+11:00',
      '2030-01-14T13:00:00+11:00',
    ],
  ])(
    'rejects a quote when %s',
    async (_caseName, proposedStartAt, proposedEndAt) => {
      const { response } = await submitQuote('providerOne', {
        proposedStartAt,
        proposedEndAt,
      });
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    },
  );

  test('rejects an updated quote when the merged end is not after the stored start', async () => {
    const { response: created } = await submitQuote('providerOne', {
      proposedStartAt: '2030-01-14T13:00:00+11:00',
      proposedEndAt: '2030-01-14T14:00:00+11:00',
    });

    expect(created.status).toBe(201);

    const updated = await request(app)
      .patch(`/api/v1/quotes/${created.body.quote.id}`)
      .set(authorization(actors.providerOne))
      .send({
        proposedEndAt: '2030-01-14T12:00:00+11:00',
      });

    expect(updated.status).toBe(400);
    expect(updated.body.error.code).toBe('INVALID_TIME_WINDOW');
  });
});

describe('Booking availability and conflict validation', () => {
  test('1. a booking inside the published availability succeeds', async () => {
    const quote = await createAcceptedQuote('providerOne');
    const response = await book(quote.id, '2030-01-14T10:00:00+11:00', '2030-01-14T12:00:00+11:00');
    expect(response.status).toBe(201);
    expect(response.body.booking.status).toBe('pending');
    bookingA = response.body.booking;
    expect(await requestStatus(bookingA.serviceRequestId)).toBe('booked');
  });

  test('a proposed quote window cannot overlap an active booking', async () => {
    const { response } = await submitQuote('providerOne', {
      proposedStartAt: '2030-01-14T11:00:00+11:00',
      proposedEndAt: '2030-01-14T13:00:00+11:00',
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('BOOKING_CONFLICT');
    expect(response.body.error.details.conflictingBookingId).toBe(bookingA.id);
  });

  test('2. a booking on a day with no availability is rejected', async () => {
    const quote = await createAcceptedQuote('providerOne');
    const response = await book(quote.id, '2030-01-17T10:00:00+11:00', '2030-01-17T12:00:00+11:00');
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('PROVIDER_UNAVAILABLE');
  });

  test('3. a booking that runs past the end of the availability window is rejected', async () => {
    const quote = await createAcceptedQuote('providerOne');
    const response = await book(quote.id, '2030-01-14T15:00:00+11:00', '2030-01-14T17:00:00+11:00');
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('PROVIDER_UNAVAILABLE');
  });

  test('4. a booking overlapping an active booking is rejected with the conflicting id', async () => {
    const quote = await createAcceptedQuote('providerOne');
    const response = await book(quote.id, '2030-01-14T11:00:00+11:00', '2030-01-14T13:00:00+11:00');
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('BOOKING_CONFLICT');
    expect(response.body.error.details.conflictingBookingId).toBe(bookingA.id);
  });

  test('5. a booking that starts exactly when another ends is allowed', async () => {
    const quote = await createAcceptedQuote('providerOne');
    const response = await book(quote.id, '2030-01-14T12:00:00+11:00', '2030-01-14T14:00:00+11:00');
    expect(response.status).toBe(201);
    bookingB = response.body.booking;
  });

  test('6. a provider with no published availability can still be booked', async () => {
    const quote = await createAcceptedQuote('providerTwo');
    const response = await book(quote.id, '2030-01-16T10:00:00+11:00', '2030-01-16T12:00:00+11:00');
    expect(response.status).toBe(201);
  });

  test('7. cancelling returns the request to quoted and notifies the provider', async () => {
    const response = await request(app)
      .patch(`/api/v1/bookings/${bookingA.id}`)
      .set(authorization(actors.customer))
      .send({ status: 'cancelled' });
    expect(response.status).toBe(200);
    expect(response.body.booking.status).toBe('cancelled');
    expect(await requestStatus(bookingA.serviceRequestId)).toBe('quoted');

    const notifications = await databaseClient.query(
      `SELECT type FROM notifications WHERE user_id = $1 AND type = 'booking_cancelled'`,
      [actors.providerOne.user.id],
    );
    expect(notifications.rowCount).toBe(1);
  });

  test('8. a cancelled booking frees its slot and its quote can be booked again', async () => {
    // The slot A occupied is free for another customer request.
    const quote = await createAcceptedQuote('providerOne');
    const other = await book(quote.id, '2030-01-14T10:00:00+11:00', '2030-01-14T11:00:00+11:00');
    expect(other.status).toBe(201);

    // The same accepted quote can be booked again (migration 009).
    const rebook = await book(bookingA.quoteId, '2030-01-14T11:00:00+11:00', '2030-01-14T12:00:00+11:00');
    expect(rebook.status).toBe(201);
    expect(await requestStatus(bookingA.serviceRequestId)).toBe('booked');
  });

  test('9. provider confirmation re-checks conflicts against other active bookings', async () => {
    const quote = await createAcceptedQuote('providerOne');
    const created = await book(quote.id, '2030-01-14T09:00:00+11:00', '2030-01-14T10:00:00+11:00');
    expect(created.status).toBe(201);
    bookingD = created.body.booking;

    // Simulate the window having been moved to collide with B while pending.
    await databaseClient.query(
      `UPDATE bookings SET starts_at = '2030-01-14T13:00:00+11:00', ends_at = '2030-01-14T15:00:00+11:00' WHERE id = $1`,
      [bookingD.id],
    );

    const confirm = await request(app)
      .patch(`/api/v1/bookings/${bookingD.id}`)
      .set(authorization(actors.providerOne))
      .send({ status: 'confirmed' });
    expect(confirm.status).toBe(409);
    expect(confirm.body.error.code).toBe('BOOKING_CONFLICT');
    expect(confirm.body.error.details.conflictingBookingId).toBe(bookingB.id);

    const cancelD = await request(app)
      .patch(`/api/v1/bookings/${bookingD.id}`)
      .set(authorization(actors.providerOne))
      .send({ status: 'cancelled' });
    expect(cancelD.status).toBe(200);
  });

  test('10. provider confirmation succeeds when nothing overlaps and notifies the customer', async () => {
    const confirm = await request(app)
      .patch(`/api/v1/bookings/${bookingB.id}`)
      .set(authorization(actors.providerOne))
      .send({ status: 'confirmed' });
    expect(confirm.status).toBe(200);
    expect(confirm.body.booking.status).toBe('confirmed');

    const notifications = await databaseClient.query(
      `SELECT type FROM notifications WHERE user_id = $1 AND type = 'booking_confirmed'`,
      [actors.customer.user.id],
    );
    expect(notifications.rowCount).toBe(1);
  });
});
