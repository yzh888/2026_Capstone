const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'booking-test-access-secret-32-characters-minimum-x';
process.env.JWT_REFRESH_SECRET = 'booking-test-refresh-secret-different-minimum-xx';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';
process.env.JWT_REFRESH_EXPIRES_IN = '7d';
// Pinned so a developer's local .env cannot change what tests 11–13 expect.
process.env.BOOKING_CANCEL_CUTOFF_HOURS = '24';

const testSchema = `workshop_ai_booking_test_${process.pid}_${Date.now()}`.toLowerCase();
process.env.DB_SCHEMA = testSchema;

const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');

jest.setTimeout(60_000);

// Week 7 — Booking & Availability.
//
// Booking rules (Sep 2026): cancelling a booking closes its service request
// and expires its open quotes; a confirmed booking cannot be cancelled by
// either party less than 24 hours before it starts.
//
// providerOne publishes availability on Mondays 09:00–16:00 Australia/Sydney.
// providerTwo publishes nothing. All booking windows below are on Monday
// 2030-01-14 (or Thursday 2030-01-17 for the "wrong day" case), expressed
// in +11:00, which is Sydney daylight time in January.

let databaseClient;
let category;
let location;
let bookingA; // Monday 10:00–12:00, later cancelled
let bookingB; // Monday 12:00–14:00, adjacent to A, confirmed in test 10
let bookingD; // Monday 09:00–10:00, pending, moved by SQL to collide with B
let bookingE; // Monday 14:00–16:00, pending, moved by SQL to start in 5 hours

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

async function quoteStatus(quoteId) {
  return (await databaseClient.query('SELECT status FROM quotes WHERE id = $1', [quoteId]))
    .rows[0].status;
}

async function bookingStatus(bookingId) {
  return (await databaseClient.query('SELECT status FROM bookings WHERE id = $1', [bookingId]))
    .rows[0].status;
}

// The cancellation cutoff is measured from the real clock, while every booking
// here is created in 2030. Moving the window by SQL puts a booking a chosen
// distance from "now" without fighting the availability rules on creation.
async function moveBookingToStartIn(bookingId, interval) {
  await databaseClient.query(
    `
      UPDATE bookings
      SET starts_at = now() + $2::interval,
          ends_at = now() + $2::interval + interval '2 hours'
      WHERE id = $1
    `,
    [bookingId, interval],
  );
}

function cancel(bookingId, actor) {
  return request(app)
    .patch(`/api/v1/bookings/${bookingId}`)
    .set(authorization(actor))
    .send({ status: 'cancelled' });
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
    expect(invalidUpdate.body.error.code).toBe('QUOTE_TIME_CONFIRMATION_REQUIRED');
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

  test('7. cancelling closes the request and its quote and notifies the provider', async () => {
    const response = await cancel(bookingA.id, actors.customer);
    expect(response.status).toBe(200);
    expect(response.body.booking.status).toBe('cancelled');
    expect(await requestStatus(bookingA.serviceRequestId)).toBe('closed');
    expect(await quoteStatus(bookingA.quoteId)).toBe('expired');

    const notifications = await databaseClient.query(
      `SELECT type FROM notifications WHERE user_id = $1 AND type = 'booking_cancelled'`,
      [actors.providerOne.user.id],
    );
    expect(notifications.rowCount).toBe(1);
  });

  test('8. a cancelled booking frees its slot but its quote cannot be booked again', async () => {
    // The slot A occupied is free for another customer request.
    const quote = await createAcceptedQuote('providerOne');
    const other = await book(quote.id, '2030-01-14T10:00:00+11:00', '2030-01-14T11:00:00+11:00');
    expect(other.status).toBe(201);

    // Cancellation closed everything, so the old quote is no longer bookable
    // and the old request accepts no new quotes.
    const rebook = await book(bookingA.quoteId, '2030-01-14T11:00:00+11:00', '2030-01-14T12:00:00+11:00');
    expect(rebook.status).toBe(409);
    expect(rebook.body.error.code).toBe('QUOTE_NOT_ACCEPTED');
    expect(await requestStatus(bookingA.serviceRequestId)).toBe('closed');

    const requote = await request(app)
      .post(`/api/v1/service-requests/${bookingA.serviceRequestId}/quotes`)
      .set(authorization(actors.providerOne))
      .send({ amountMinor: 9000, currency: 'AUD', message: 'Second attempt.' });
    expect(requote.status).toBe(409);
    expect(requote.body.error.code).toBe('REQUEST_NOT_QUOTABLE');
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

  test('11. a confirmed booking cannot be cancelled by either party inside the 24 hour cutoff', async () => {
    await moveBookingToStartIn(bookingB.id, '2 hours');
    // Booked long enough ago that the customer's grace period has ended.
    await databaseClient.query(
      `UPDATE bookings SET created_at = now() - interval '2 hours' WHERE id = $1`,
      [bookingB.id],
    );

    const byCustomer = await cancel(bookingB.id, actors.customer);
    expect(byCustomer.status).toBe(409);
    expect(byCustomer.body.error.code).toBe('CANCELLATION_WINDOW_PASSED');
    expect(byCustomer.body.error.details.cutoffHours).toBe(24);

    const byProvider = await cancel(bookingB.id, actors.providerOne);
    expect(byProvider.status).toBe(409);
    expect(byProvider.body.error.code).toBe('CANCELLATION_WINDOW_PASSED');

    // Nothing was closed by the refused attempts.
    expect(await bookingStatus(bookingB.id)).toBe('confirmed');
    expect(await requestStatus(bookingB.serviceRequestId)).toBe('booked');
    expect(await quoteStatus(bookingB.quoteId)).toBe('accepted');
  });

  test('12. a pending booking can still be cancelled inside the cutoff', async () => {
    const quote = await createAcceptedQuote('providerOne');
    const created = await book(quote.id, '2030-01-14T14:00:00+11:00', '2030-01-14T16:00:00+11:00');
    expect(created.status).toBe(201);
    bookingE = created.body.booking;
    await moveBookingToStartIn(bookingE.id, '5 hours');

    const response = await cancel(bookingE.id, actors.customer);
    expect(response.status).toBe(200);
    expect(response.body.booking.status).toBe('cancelled');
    expect(await requestStatus(bookingE.serviceRequestId)).toBe('closed');
  });

  test('13. a confirmed booking more than 24 hours away can be cancelled and closes everything', async () => {
    await moveBookingToStartIn(bookingB.id, '3 days');

    const response = await cancel(bookingB.id, actors.customer);
    expect(response.status).toBe(200);
    expect(response.body.booking.status).toBe('cancelled');
    expect(await requestStatus(bookingB.serviceRequestId)).toBe('closed');
    expect(await quoteStatus(bookingB.quoteId)).toBe('expired');
  });
});

describe('Provider operational suspension and bookings', () => {
  async function setOperationalStatus(status) {
    const result = await databaseClient.query(
      `
        UPDATE providers
        SET operational_status = $2
        WHERE id = $1
        RETURNING operational_status
      `,
      [actors.providerTwo.provider.id, status],
    );

    expect(result.rows[0].operational_status).toBe(status);
  }

  afterEach(async () => {
    await setOperationalStatus('active');
  });

  test('blocks a new Booking from an already accepted Quote and permits it after restoration', async () => {
    const quote = await createAcceptedQuote('providerTwo');
    const originalRequestStatus = await requestStatus(
      quote.serviceRequestId,
    );

    await setOperationalStatus('suspended');

    const refused = await book(
      quote.id,
      '2030-01-20T10:00:00+11:00',
      '2030-01-20T12:00:00+11:00',
    );

    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('PROVIDER_SUSPENDED');
    expect(await quoteStatus(quote.id)).toBe('accepted');
    expect(await requestStatus(quote.serviceRequestId))
      .toBe(originalRequestStatus);

    const stored = await databaseClient.query(
      'SELECT COUNT(*)::int AS count FROM bookings WHERE quote_id = $1',
      [quote.id],
    );
    expect(stored.rows[0].count).toBe(0);

    await setOperationalStatus('active');

    const restored = await book(
      quote.id,
      '2030-01-20T10:00:00+11:00',
      '2030-01-20T12:00:00+11:00',
    );

    expect(restored.status).toBe(201);
    expect(restored.body.booking.quoteId).toBe(quote.id);
  });

  test('keeps an existing Booking readable and allows Provider fulfilment after suspension', async () => {
    const quote = await createAcceptedQuote('providerTwo');
    const created = await book(
      quote.id,
      '2030-01-21T10:00:00+11:00',
      '2030-01-21T12:00:00+11:00',
    );
    expect(created.status).toBe(201);

    const bookingId = created.body.booking.id;
    await setOperationalStatus('suspended');

    const providerRead = await request(app)
      .get(`/api/v1/bookings/${bookingId}`)
      .set(authorization(actors.providerTwo));
    expect(providerRead.status).toBe(200);

    const customerRead = await request(app)
      .get(`/api/v1/bookings/${bookingId}`)
      .set(authorization(actors.customer));
    expect(customerRead.status).toBe(200);

    const confirmed = await request(app)
      .patch(`/api/v1/bookings/${bookingId}`)
      .set(authorization(actors.providerTwo))
      .send({ status: 'confirmed' });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.booking.status).toBe('confirmed');

    const payment = await request(app)
      .post(`/api/v1/bookings/${bookingId}/payments`)
      .set(authorization(actors.customer))
      .send({});
    expect(payment.status).toBe(201);
    const paid = await request(app)
      .post(`/api/v1/payments/${payment.body.payment.id}/confirm`)
      .set(authorization(actors.customer));
    expect(paid.status).toBe(200);

    const inProgress = await request(app)
      .patch(`/api/v1/bookings/${bookingId}`)
      .set(authorization(actors.providerTwo))
      .send({ status: 'in_progress' });
    expect(inProgress.status).toBe(200);

    const completed = await request(app)
      .patch(`/api/v1/bookings/${bookingId}`)
      .set(authorization(actors.providerTwo))
      .send({ status: 'completed' });
    expect(completed.status).toBe(200);
    expect(await bookingStatus(bookingId)).toBe('completed');
  });
});
