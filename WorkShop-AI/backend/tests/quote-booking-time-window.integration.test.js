const { installTestSchema, dropTestSchema } = require('./helpers/test-schema');
const request = require('supertest');
const { app } = require('../src/app');
const { getPool, closePool } = require('../src/config/database');

jest.setTimeout(60_000);

const actors = {};
let db;
let categoryId;
let locationId;
const start = '2030-01-14T10:00:00+11:00';
const end = '2030-01-14T12:00:00+11:00';
const partialStart = '2030-01-14T15:00:00+11:00';
const partialEnd = '2030-01-14T17:00:00+11:00';

function auth(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

async function register(key) {
  const response = await request(app).post('/api/v1/auth/register').send({
    name: `Window ${key}`,
    email: `${key}@quote-window.test`,
    password: 'Quote-Window-Test-Password-42',
  });
  expect(response.status).toBe(201);
  actors[key] = { ...response.body.tokens, user: response.body.user };
}

async function refresh(actor) {
  const response = await request(app).post('/api/v1/auth/refresh').send({
    refreshToken: actor.refreshToken,
  });
  expect(response.status).toBe(200);
  Object.assign(actor, response.body.tokens);
}

async function availability(rows = [[1, '09:00', '16:00', 'Australia/Sydney']]) {
  await db.query('DELETE FROM availability WHERE provider_id = $1', [actors.provider.provider.id]);
  for (const [day, from, until, timezone, validFrom = null, validUntil = null] of rows) {
    await db.query(
      `INSERT INTO availability
       (provider_id, day_of_week, start_time, end_time, timezone, valid_from, valid_until)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [actors.provider.provider.id, day, from, until, timezone, validFrom, validUntil],
    );
  }
}

async function serviceRequest(fields = {}) {
  const response = await request(app)
    .post('/api/v1/service-requests')
    .set(auth(actors.customer))
    .send({
      rawQuery: 'Fix a faulty power point',
      providerId: actors.provider.provider.id,
      categoryId,
      locationId,
      currency: 'AUD',
      preferredStartAt: start,
      preferredEndAt: end,
      ...fields,
    });
  expect(response.status).toBe(201);
  return response.body.serviceRequest;
}

function quote(serviceRequestId, fields = {}) {
  return request(app)
    .post(`/api/v1/service-requests/${serviceRequestId}/quotes`)
    .set(auth(actors.provider))
    .send({ amountMinor: 12000, currency: 'AUD', message: 'Electrical repair.', ...fields });
}

async function accept(quoteId) {
  const response = await request(app)
    .patch(`/api/v1/quotes/${quoteId}`)
    .set(auth(actors.customer))
    .send({ status: 'accepted' });
  expect(response.status).toBe(200);
  return response.body.quote;
}

function book(quoteId, startsAt = start, endsAt = end) {
  return request(app)
    .post('/api/v1/bookings')
    .set(auth(actors.customer))
    .send({ quoteId, locationId, startsAt, endsAt });
}

function expectWindow(record, startsAt, endsAt) {
  expect(new Date(record.proposedStartAt).toISOString()).toBe(new Date(startsAt).toISOString());
  expect(new Date(record.proposedEndAt).toISOString()).toBe(new Date(endsAt).toISOString());
}

async function expectUnquoted(requestId) {
  const quotes = await db.query('SELECT count(*)::int AS count FROM quotes WHERE service_request_id = $1', [requestId]);
  const stored = await db.query('SELECT status FROM service_requests WHERE id = $1', [requestId]);
  const notifications = await db.query(
    `SELECT count(*)::int AS count FROM notifications
     WHERE type = 'quote_received' AND metadata->>'requestId' = $1`,
    [requestId],
  );
  expect(quotes.rows[0].count).toBe(0);
  expect(stored.rows[0].status).toBe('open');
  expect(notifications.rows[0].count).toBe(0);
}

beforeAll(async () => {
  await installTestSchema();
  db = getPool();
  categoryId = (await db.query("SELECT id FROM categories WHERE slug = 'electrician'")).rows[0].id;
  locationId = (await db.query(
    `INSERT INTO locations (country_code, city, district, address, latitude, longitude)
     VALUES ('AU', 'Sydney', 'Newtown', '1 King St', -33.8969, 151.1793) RETURNING id`,
  )).rows[0].id;
  await register('customer');
  await register('provider');
  await register('admin');
  const provider = await request(app)
    .post('/api/v1/providers')
    .set(auth(actors.provider))
    .send({ businessName: 'Window Electrical', experienceYears: 5 });
  expect(provider.status).toBe(201);
  actors.provider.provider = provider.body.provider;
  await refresh(actors.provider);
  await db.query("INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = 'admin'", [actors.admin.user.id]);
  await refresh(actors.admin);
});

beforeEach(async () => {
  await db.query("UPDATE bookings SET status = 'cancelled' WHERE provider_id = $1", [actors.provider.provider.id]);
  await availability();
});

afterAll(async () => {
  await closePool();
  await dropTestSchema();
});

test('inherits and freezes the complete request window for a normal quote and booking', async () => {
  const sr = await serviceRequest();
  const response = await quote(sr.id);
  expect(response.status).toBe(201);
  expectWindow(response.body.quote, start, end);
  expect(response.body.quote.timeWindowConfirmed).toBe(true);
  expect(response.body.quote.outsideAvailabilityConfirmed).toBe(false);
  await db.query(
    'UPDATE service_requests SET preferred_start_at = $2, preferred_end_at = $3 WHERE id = $1',
    [sr.id, '2030-01-14T13:00:00+11:00', '2030-01-14T14:00:00+11:00'],
  );
  const accepted = await accept(response.body.quote.id);
  expectWindow(accepted, start, end);
  const mismatch = await book(accepted.id, '2030-01-14T13:00:00+11:00', '2030-01-14T14:00:00+11:00');
  expect(mismatch.status).toBe(409);
  expect(mismatch.body.error.code).toBe('QUOTE_TIME_MISMATCH');
  const booked = await book(accepted.id);
  expect(booked.status).toBe(201);
  expect(new Date(booked.body.booking.startsAt).toISOString()).toBe(new Date(start).toISOString());
  expect(new Date(booked.body.booking.endsAt).toISOString()).toBe(new Date(end).toISOString());
  // The provider already agreed to this time in the quote, so it needs no further confirmation.
  expect(booked.body.booking.status).toBe('confirmed');
  const notification = await db.query(
    `SELECT metadata FROM notifications
     WHERE user_id = $1 AND type = 'booking_created' AND metadata->>'bookingId' = $2`,
    [actors.provider.user.id, booked.body.booking.id],
  );
  expect(notification.rows[0].metadata.params).toEqual({ origin: 'accepted_quote_confirmed' });
});

test.each([undefined, false])('partial availability needs an explicit provider confirmation (%s)', async confirmOutsideAvailability => {
  const sr = await serviceRequest({ preferredStartAt: partialStart, preferredEndAt: partialEnd });
  const response = await quote(sr.id, { confirmOutsideAvailability });
  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe('QUOTE_TIME_CONFIRMATION_REQUIRED');
  await expectUnquoted(sr.id);
});

test('an explicitly confirmed partial quote keeps the full original window through booking confirmation', async () => {
  const sr = await serviceRequest({ preferredStartAt: partialStart, preferredEndAt: partialEnd });
  const response = await quote(sr.id, { confirmOutsideAvailability: true });
  expect(response.status).toBe(201);
  expectWindow(response.body.quote, partialStart, partialEnd);
  expect(response.body.quote.timeWindowConfirmed).toBe(true);
  expect(response.body.quote.outsideAvailabilityConfirmed).toBe(true);
  const accepted = await accept(response.body.quote.id);
  const clipped = await book(accepted.id, partialStart, '2030-01-14T16:00:00+11:00');
  expect(clipped.status).toBe(409);
  expect(clipped.body.error.code).toBe('QUOTE_TIME_MISMATCH');
  const booked = await book(accepted.id, partialStart, partialEnd);
  expect(booked.status).toBe(201);
  expect(new Date(booked.body.booking.endsAt).toISOString()).toBe(new Date(partialEnd).toISOString());
  // The provider confirmed the full window in the quote, so the booking is confirmed on creation.
  expect(booked.body.booking.status).toBe('confirmed');
  const again = await request(app)
    .patch(`/api/v1/bookings/${booked.body.booking.id}`)
    .set(auth(actors.provider))
    .send({ status: 'confirmed' });
  expect(again.status).toBe(409);
  expect(again.body.error.code).toBe('INVALID_STATUS_TRANSITION');
});

test.each([
  ['no overlap', '2030-01-14T17:00:00+11:00', '2030-01-14T18:00:00+11:00'],
  ['touches closing time', '2030-01-14T16:00:00+11:00', '2030-01-14T17:00:00+11:00'],
  ['touches opening time', '2030-01-14T08:00:00+11:00', '2030-01-14T09:00:00+11:00'],
])('confirmation cannot authorize a window that %s', async (_name, from, until) => {
  const sr = await serviceRequest({ preferredStartAt: from, preferredEndAt: until });
  const response = await quote(sr.id, { confirmOutsideAvailability: true });
  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe('PROVIDER_UNAVAILABLE');
  await expectUnquoted(sr.id);
});

test('price edits preserve confirmation but a changed partial window needs a new confirmation', async () => {
  const sr = await serviceRequest({ preferredStartAt: partialStart, preferredEndAt: partialEnd });
  const created = await quote(sr.id, { confirmOutsideAvailability: true });
  expect(created.status).toBe(201);
  const id = created.body.quote.id;
  const price = await request(app).patch(`/api/v1/quotes/${id}`).set(auth(actors.provider)).send({ amountMinor: 14000 });
  expect(price.status).toBe(200);
  expect(price.body.quote.outsideAvailabilityConfirmed).toBe(true);
  expectWindow(price.body.quote, partialStart, partialEnd);
  const proposedEndAt = '2030-01-14T18:00:00+11:00';
  const refused = await request(app).patch(`/api/v1/quotes/${id}`).set(auth(actors.provider)).send({ proposedEndAt });
  expect(refused.status).toBe(409);
  expect(refused.body.error.code).toBe('QUOTE_TIME_CONFIRMATION_REQUIRED');
  const stored = await request(app).get(`/api/v1/quotes/${id}`).set(auth(actors.provider));
  expect(stored.status).toBe(200);
  expectWindow(stored.body.quote, partialStart, partialEnd);
  const changed = await request(app).patch(`/api/v1/quotes/${id}`).set(auth(actors.provider)).send({ proposedEndAt, confirmOutsideAvailability: true });
  expect(changed.status).toBe(200);
  expectWindow(changed.body.quote, partialStart, proposedEndAt);
  expect(changed.body.quote.outsideAvailabilityConfirmed).toBe(true);
});

test.each([
  ['the same timestamps', partialStart, partialEnd],
  ['equivalent UTC timestamps', '2030-01-14T04:00:00Z', '2030-01-14T06:00:00Z'],
])('a price edit returning %s preserves the existing confirmation', async (_name, proposedStartAt, proposedEndAt) => {
  const sr = await serviceRequest({ preferredStartAt: partialStart, preferredEndAt: partialEnd });
  const created = await quote(sr.id, { confirmOutsideAvailability: true });
  expect(created.status).toBe(201);
  const response = await request(app)
    .patch(`/api/v1/quotes/${created.body.quote.id}`)
    .set(auth(actors.provider))
    .send({ amountMinor: 14000, proposedStartAt, proposedEndAt });
  expect(response.status).toBe(200);
  expect(response.body.quote.amountMinor).toBe(14000);
  expect(response.body.quote.timeWindowConfirmed).toBe(true);
  expect(response.body.quote.outsideAvailabilityConfirmed).toBe(true);
  expectWindow(response.body.quote, partialStart, partialEnd);
});

test.each(['customer', 'admin'])('%s cannot authorize new outside-availability time', async key => {
  const sr = await serviceRequest();
  const created = await quote(sr.id);
  expect(created.status).toBe(201);
  const response = await request(app)
    .patch(`/api/v1/quotes/${created.body.quote.id}`)
    .set(auth(actors[key]))
    .send({ proposedStartAt: partialStart, proposedEndAt: partialEnd, confirmOutsideAvailability: true });
  expect(response.status).toBe(403);
  expect(response.body.error.code).toBe('FORBIDDEN');
  const stored = await request(app).get(`/api/v1/quotes/${created.body.quote.id}`).set(auth(actors.provider));
  expectWindow(stored.body.quote, start, end);
  expect(stored.body.quote.outsideAvailabilityConfirmed).toBe(false);
});

test('clients cannot set the server-owned confirmation markers', async () => {
  const sr = await serviceRequest();
  const response = await quote(sr.id, { timeWindowConfirmed: true, outsideAvailabilityConfirmed: true });
  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe('VALIDATION_ERROR');
  await expectUnquoted(sr.id);
});

test('partial confirmation never exempts the full quoted window from active booking conflicts', async () => {
  const sr = await serviceRequest({ preferredStartAt: partialStart, preferredEndAt: partialEnd });
  const created = await quote(sr.id, { confirmOutsideAvailability: true });
  expect(created.status).toBe(201);
  const accepted = await accept(created.body.quote.id);
  await availability([[1, '09:00', '18:00', 'Australia/Sydney']]);
  const other = await serviceRequest({ preferredStartAt: null, preferredEndAt: null });
  const otherQuote = await quote(other.id);
  expect(otherQuote.status).toBe(201);
  await accept(otherQuote.body.quote.id);
  const occupied = await book(otherQuote.body.quote.id, '2030-01-14T16:30:00+11:00', '2030-01-14T17:30:00+11:00');
  expect(occupied.status).toBe(201);
  await availability();
  const refused = await book(accepted.id, partialStart, partialEnd);
  expect(refused.status).toBe(409);
  expect(refused.body.error.code).toBe('BOOKING_CONFLICT');
  expect(refused.body.error.details.conflictingBookingId).toBe(occupied.body.booking.id);
  const newRequest = await serviceRequest({ preferredStartAt: partialStart, preferredEndAt: partialEnd });
  const refusedQuote = await quote(newRequest.id, { confirmOutsideAvailability: true });
  expect(refusedQuote.status).toBe(409);
  expect(refusedQuote.body.error.code).toBe('BOOKING_CONFLICT');
  await expectUnquoted(newRequest.id);
  const bookings = await db.query('SELECT count(*)::int AS count FROM bookings WHERE quote_id = $1', [accepted.id]);
  expect(bookings.rows[0].count).toBe(0);
});

test('concurrent bookings and a repeated submission still create only one booking and notification', async () => {
  const first = await serviceRequest();
  const second = await serviceRequest();
  const a = await quote(first.id);
  const b = await quote(second.id);
  expect(a.status).toBe(201);
  expect(b.status).toBe(201);
  await accept(a.body.quote.id);
  await accept(b.body.quote.id);
  const before = await db.query("SELECT count(*)::int AS count FROM notifications WHERE type = 'booking_created'");
  const results = await Promise.all([book(a.body.quote.id), book(b.body.quote.id)]);
  expect(results.map(result => result.status).sort()).toEqual([201, 409]);
  expect(results.find(result => result.status === 409).body.error.code).toBe('BOOKING_CONFLICT');
  const winner = results.find(result => result.status === 201).body.booking;
  const retry = await book(winner.quoteId);
  expect(retry.status).toBe(409);
  const stored = await db.query('SELECT count(*)::int AS count FROM bookings WHERE service_request_id = ANY($1::uuid[])', [[first.id, second.id]]);
  const after = await db.query("SELECT count(*)::int AS count FROM notifications WHERE type = 'booking_created'");
  expect(stored.rows[0].count).toBe(1);
  expect(after.rows[0].count).toBe(before.rows[0].count + 1);
});

test.each(['flexible', 'legacy'])('%s quotes keep the existing customer-selected booking window', async mode => {
  const sr = await serviceRequest(mode === 'flexible' ? { preferredStartAt: null, preferredEndAt: null } : {});
  const created = await quote(sr.id);
  expect(created.status).toBe(201);
  if (mode === 'legacy') {
    await db.query('UPDATE quotes SET time_window_confirmed = FALSE, outside_availability_confirmed = FALSE WHERE id = $1', [created.body.quote.id]);
  } else {
    expect(created.body.quote.timeWindowConfirmed).toBe(false);
    expect(created.body.quote.proposedStartAt).toBeNull();
    expect(created.body.quote.proposedEndAt).toBeNull();
  }
  await accept(created.body.quote.id);
  const booked = await book(created.body.quote.id, '2030-01-14T13:00:00+11:00', '2030-01-14T14:00:00+11:00');
  expect(booked.status).toBe(201);
  // The provider never agreed to this time, so the booking still waits for them.
  expect(booked.body.booking.status).toBe('pending');
  const confirmed = await request(app)
    .patch(`/api/v1/bookings/${booked.body.booking.id}`)
    .set(auth(actors.provider))
    .send({ status: 'confirmed' });
  expect(confirmed.status).toBe(200);
  expect(confirmed.body.booking.status).toBe('confirmed');
});

test('an unpublished provider schedule retains its existing quote and booking behavior', async () => {
  await availability([]);
  const sr = await serviceRequest();
  const response = await quote(sr.id);
  expect(response.status).toBe(201);
  expect(response.body.quote.outsideAvailabilityConfirmed).toBe(false);
  await accept(response.body.quote.id);
  const booked = await book(response.body.quote.id);
  expect(booked.status).toBe(201);
});

test('uses the provider timezone and inclusive local validity dates for UTC inputs', async () => {
  const from = '2030-01-13T23:00:00Z';
  const until = '2030-01-14T01:00:00Z';
  await availability([[1, '09:00', '16:00', 'Australia/Sydney', '2030-01-14', '2030-01-14']]);
  const sr = await serviceRequest({ preferredStartAt: from, preferredEndAt: until });
  const response = await quote(sr.id);
  expect(response.status).toBe(201);
  expectWindow(response.body.quote, from, until);
  expect(response.body.quote.outsideAvailabilityConfirmed).toBe(false);
  await availability([[1, '09:00', '16:00', 'Australia/Sydney', '2030-01-15', '2030-01-15']]);
  const expired = await serviceRequest({ preferredStartAt: from, preferredEndAt: until });
  const refused = await quote(expired.id, { confirmOutsideAvailability: true });
  expect(refused.status).toBe(409);
  expect(refused.body.error.code).toBe('PROVIDER_UNAVAILABLE');
});

test.each([
  ['spring forward', '2030-10-06T01:30:00+10:00', '2030-10-06T03:30:00+11:00'],
  ['fall back', '2030-04-07T02:30:00+11:00', '2030-04-07T02:30:00+10:00'],
])('keeps real instants across Sydney %s', async (_name, from, until) => {
  await availability([[0, '01:00', '04:00', 'Australia/Sydney']]);
  const sr = await serviceRequest({ preferredStartAt: from, preferredEndAt: until });
  const response = await quote(sr.id);
  expect(response.status).toBe(201);
  expectWindow(response.body.quote, from, until);
  expect(response.body.quote.outsideAvailabilityConfirmed).toBe(false);
  expect(new Date(until) - new Date(from)).toBe(60 * 60 * 1000);
  await accept(response.body.quote.id);
  const booked = await book(response.body.quote.id, from, until);
  expect(booked.status).toBe(201);
});

test.each([
  ['first occurrence', '2030-04-07T02:20:00+11:00', '2030-04-07T02:40:00+11:00'],
  ['second occurrence', '2030-04-07T02:20:00+10:00', '2030-04-07T02:40:00+10:00'],
])('a narrow Sunday availability includes the %s of the repeated hour', async (_name, from, until) => {
  await availability([[0, '02:15', '02:45', 'Australia/Sydney']]);
  const sr = await serviceRequest({ preferredStartAt: from, preferredEndAt: until });
  const response = await quote(sr.id);
  expect(response.status).toBe(201);
  expectWindow(response.body.quote, from, until);
  expect(response.body.quote.outsideAvailabilityConfirmed).toBe(false);
  await accept(response.body.quote.id);
  const booked = await book(response.body.quote.id, from, until);
  expect(booked.status).toBe(201);
});

test('the gap between repeated narrow Sunday windows is not published availability', async () => {
  await availability([[0, '02:15', '02:45', 'Australia/Sydney']]);
  const from = '2030-04-07T02:45:00+11:00';
  const until = '2030-04-07T02:15:00+10:00';
  const sr = await serviceRequest({ preferredStartAt: from, preferredEndAt: until });
  const response = await quote(sr.id, { confirmOutsideAvailability: true });
  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe('PROVIDER_UNAVAILABLE');
  await expectUnquoted(sr.id);
});

test.each([
  ['adjacent rows', [['09:00', '12:00'], ['12:00', '16:00']], false],
  ['overlapping rows', [['09:00', '13:00'], ['11:00', '16:00']], false],
  ['rows with a gap', [['09:00', '12:00'], ['13:00', '16:00']], true],
])('uses the union of %s without inventing coverage over gaps', async (_name, rows, partial) => {
  await availability(rows.map(([from, until]) => [1, from, until, 'Australia/Sydney']));
  const sr = await serviceRequest({ preferredEndAt: '2030-01-14T15:00:00+11:00' });
  const response = await quote(sr.id);
  if (partial) {
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('QUOTE_TIME_CONFIRMATION_REQUIRED');
    const confirmed = await quote(sr.id, { confirmOutsideAvailability: true });
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.quote.outsideAvailabilityConfirmed).toBe(true);
    expectWindow(confirmed.body.quote, start, '2030-01-14T15:00:00+11:00');
  } else {
    expect(response.status).toBe(201);
    expect(response.body.quote.outsideAvailabilityConfirmed).toBe(false);
  }
});

test('a real gap across provider-local midnight requires confirmation of the full window', async () => {
  await availability([
    [1, '23:00', '23:59', 'Australia/Sydney'],
    [2, '00:00', '02:00', 'Australia/Sydney'],
  ]);
  const from = '2030-01-14T23:30:00+11:00';
  const until = '2030-01-15T01:00:00+11:00';
  const sr = await serviceRequest({ preferredStartAt: from, preferredEndAt: until });
  const response = await quote(sr.id);
  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe('QUOTE_TIME_CONFIRMATION_REQUIRED');
  const confirmed = await quote(sr.id, { confirmOutsideAvailability: true });
  expect(confirmed.status).toBe(201);
  expectWindow(confirmed.body.quote, from, until);
  expect(confirmed.body.quote.outsideAvailabilityConfirmed).toBe(true);
});

describe('cancelling a booking confirmed at the quoted time', () => {
  async function confirmedBookingStartingSoon(bookedMinutesAgo) {
    const sr = await serviceRequest();
    const created = await quote(sr.id);
    expect(created.status).toBe(201);
    await accept(created.body.quote.id);
    const booked = await book(created.body.quote.id);
    expect(booked.status).toBe(201);
    expect(booked.body.booking.status).toBe('confirmed');
    // Move it inside the 24 hour cutoff and set when it was booked.
    await db.query(
      `UPDATE bookings
       SET starts_at = now() + interval '2 hours', ends_at = now() + interval '4 hours',
           created_at = now() - make_interval(mins => $2)
       WHERE id = $1`,
      [booked.body.booking.id, bookedMinutesAgo],
    );
    return booked.body.booking.id;
  }

  function cancel(bookingId, actor) {
    return request(app)
      .patch(`/api/v1/bookings/${bookingId}`)
      .set(auth(actor))
      .send({ status: 'cancelled' });
  }

  test('the provider cannot cancel inside the cutoff, but the customer can during the grace period', async () => {
    const bookingId = await confirmedBookingStartingSoon(5);

    const byProvider = await cancel(bookingId, actors.provider);
    expect(byProvider.status).toBe(409);
    expect(byProvider.body.error.code).toBe('CANCELLATION_WINDOW_PASSED');

    const byCustomer = await cancel(bookingId, actors.customer);
    expect(byCustomer.status).toBe(200);
    expect(byCustomer.body.booking.status).toBe('cancelled');
  });

  test('after the grace period the customer is held to the cutoff too', async () => {
    const bookingId = await confirmedBookingStartingSoon(90);

    const byCustomer = await cancel(bookingId, actors.customer);
    expect(byCustomer.status).toBe(409);
    expect(byCustomer.body.error.code).toBe('CANCELLATION_WINDOW_PASSED');
  });
});
