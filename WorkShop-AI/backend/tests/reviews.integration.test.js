const { dropTestSchema, installTestSchema, testSchema } = require('./helpers/test-schema');

const request = require('supertest');
const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');
const { createTokenPair } = require('../src/services/token.service');

jest.setTimeout(60_000);

// Test-side SQL always names the temporary schema.
const schema = `"${testSchema}"`;

let db;
let locationId;
let emailCount = 0;

let customer;
let otherCustomer;
let provider;
let otherProvider;
let admin;

async function addUser(name, roles = []) {
  emailCount += 1;
  const email = `${name.toLowerCase().replace(' ', '.')}.${emailCount}@example.test`;
  const result = await db.query(
    `INSERT INTO ${schema}.users (email, display_name) VALUES ($1, $2) RETURNING id`,
    [email, name],
  );
  const userId = result.rows[0].id;

  if (roles.length > 0) {
    const assigned = await db.query(
      `INSERT INTO ${schema}.user_roles (user_id, role_id)
       SELECT $1, id FROM ${schema}.roles WHERE code = ANY($2::varchar[])
       RETURNING role_id`,
      [userId, roles],
    );
    if (assigned.rowCount !== roles.length) {
      throw new Error('A test user role was not seeded.');
    }
  }

  return userId;
}

function login(userId, roles) {
  const { accessToken } = createTokenPair({ id: userId, roles }).response;
  return { Authorization: `Bearer ${accessToken}` };
}

async function addCustomer(name) {
  const id = await addUser(name, ['customer']);
  return { id, headers: login(id, ['customer']) };
}

async function addProvider(name, businessName) {
  const userId = await addUser(name, ['customer', 'provider']);
  const result = await db.query(
    `INSERT INTO ${schema}.providers (user_id, business_name, verification_status)
     VALUES ($1, $2, 'verified') RETURNING id`,
    [userId, businessName],
  );
  return { id: result.rows[0].id, userId, headers: login(userId, ['customer', 'provider']) };
}

// Bookings are set up directly in SQL; reviews always go through the API.
async function addBooking(customerId, providerId, status = 'completed') {
  const serviceRequest = await db.query(
    `INSERT INTO ${schema}.service_requests (customer_id, location_id, raw_query)
     VALUES ($1, $2, 'Fix a leaking kitchen tap') RETURNING id`,
    [customerId, locationId],
  );
  const quote = await db.query(
    `INSERT INTO ${schema}.quotes (service_request_id, provider_id, amount_minor, currency, status)
     VALUES ($1, $2, 12000, 'AUD', 'accepted') RETURNING id`,
    [serviceRequest.rows[0].id, providerId],
  );
  const booking = await db.query(
    `INSERT INTO ${schema}.bookings
       (customer_id, provider_id, service_request_id, quote_id, location_id,
        starts_at, ends_at, agreed_price_minor, currency, status)
     VALUES ($1, $2, $3, $4, $5, NOW() - INTERVAL '3 hours', NOW() - INTERVAL '2 hours',
             12000, 'AUD', $6)
     RETURNING id`,
    [customerId, providerId, serviceRequest.rows[0].id, quote.rows[0].id, locationId, status],
  );
  return booking.rows[0].id;
}

// Scores are [overall, serviceQuality, communication, priceSatisfaction, punctuality].
function reviewBody(scores, reviewText) {
  const body = {
    overallRating: scores[0],
    serviceQualityRating: scores[1],
    communicationRating: scores[2],
    priceSatisfactionRating: scores[3],
    punctualityRating: scores[4],
  };
  if (reviewText !== undefined) body.reviewText = reviewText;
  return body;
}

const goodReview = reviewBody([5, 5, 5, 4, 5], 'Arrived on time and fixed the leaking tap.');

function postReview(bookingId, body, headers) {
  const call = request(app).post(`/api/v1/bookings/${bookingId}/reviews`);
  if (headers) call.set(headers);
  return call.send(body);
}

function getBookingReview(bookingId, headers) {
  const call = request(app).get(`/api/v1/bookings/${bookingId}/reviews`);
  if (headers) call.set(headers);
  return call;
}

async function savedReviews(bookingId) {
  const result = await db.query(
    `SELECT * FROM ${schema}.reviews WHERE booking_id = $1`,
    [bookingId],
  );
  return result.rows;
}

async function storedRating(providerId) {
  const result = await db.query(
    `SELECT rating_average, rating_count FROM ${schema}.providers WHERE id = $1`,
    [providerId],
  );
  return {
    average: Number(result.rows[0].rating_average),
    count: result.rows[0].rating_count,
  };
}

async function tableSchema(connection) {
  const result = await connection.query(
    `SELECT n.nspname AS schema
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.oid = to_regclass('reviews')`,
  );
  return result.rows[0]?.schema;
}

beforeAll(async () => {
  await installTestSchema();
  db = new Client(getDatabaseConfig());
  await db.connect();

  // Stop early if the app would read or write reviews outside the test schema.
  for (const connection of [db, getPool()]) {
    const found = await tableSchema(connection);
    if (found !== testSchema) {
      throw new Error(`reviews resolved to schema ${found}, not the test schema.`);
    }
  }

  const location = await db.query(
    `INSERT INTO ${schema}.locations (country_code, city, latitude, longitude)
     VALUES ('AU', 'Sydney', -33.8688, 151.2093) RETURNING id`,
  );
  locationId = location.rows[0].id;

  customer = await addCustomer('Emma Chen');
  otherCustomer = await addCustomer('James Wilson');
  provider = await addProvider('Liam Brown', 'Brown Plumbing');
  otherProvider = await addProvider('Olivia Taylor', 'Taylor Electrical');
  const adminId = await addUser('Sophie Martin');
  const assignedRole = await db.query(
    `INSERT INTO ${schema}.user_roles (user_id, role_id)
     SELECT $1, id FROM ${schema}.roles WHERE code = 'admin'
     RETURNING role_id`,
    [adminId],
  );
  if (assignedRole.rowCount !== 1) {
    throw new Error('The test admin role was not seeded.');
  }
  admin = { id: adminId, headers: login(adminId, ['admin']) };
});

afterAll(async () => {
  if (db) await db.end();
  await closePool();
  await dropTestSchema();
});

describe('creating a review', () => {
  test('lets the customer review a completed booking', async () => {
    const booking = await addBooking(customer.id, provider.id);

    const response = await postReview(booking, goodReview, customer.headers);

    expect(response.status).toBe(201);
    expect(response.body.review).toMatchObject({
      bookingId: booking,
      providerId: provider.id,
      overallRating: 5,
      serviceQualityRating: 5,
      communicationRating: 5,
      priceSatisfactionRating: 4,
      punctualityRating: 5,
      reviewText: 'Arrived on time and fixed the leaking tap.',
    });

    const rows = await savedReviews(booking);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: response.body.review.id,
      customer_id: customer.id,
      provider_id: provider.id,
      overall_rating: 5,
      price_satisfaction_rating: 4,
      review_text: 'Arrived on time and fixed the leaking tap.',
    });
  });

  test.each(['pending', 'confirmed', 'in_progress', 'cancelled'])(
    'rejects a review when the booking is %s',
    async (status) => {
      const booking = await addBooking(customer.id, provider.id, status);

      const response = await postReview(booking, goodReview, customer.headers);

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('BOOKING_NOT_COMPLETED');
      expect(await savedReviews(booking)).toHaveLength(0);
    },
  );

  test('rejects a review from another customer', async () => {
    const booking = await addBooking(customer.id, provider.id);

    const response = await postReview(booking, goodReview, otherCustomer.headers);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
    expect(await savedReviews(booking)).toHaveLength(0);
  });

  test('rejects a review from the booking provider', async () => {
    const booking = await addBooking(customer.id, provider.id);

    const response = await postReview(booking, goodReview, provider.headers);

    expect(response.status).toBe(403);
    expect(await savedReviews(booking)).toHaveLength(0);
  });

  test('rejects an anonymous review', async () => {
    const booking = await addBooking(customer.id, provider.id);

    const response = await postReview(booking, goodReview);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('AUTHENTICATION_REQUIRED');
    expect(await savedReviews(booking)).toHaveLength(0);
  });

  test('returns 404 for an unknown booking and 400 for a bad id', async () => {
    const unknown = await postReview('00000000-0000-4000-8000-000000000000', goodReview, customer.headers);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('BOOKING_NOT_FOUND');

    const badId = await postReview('not-a-uuid', goodReview, customer.headers);
    expect(badId.status).toBe(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('one review per booking', () => {
  test('rejects a second review for the same booking', async () => {
    const shop = await addProvider('Noah Davis', 'Davis Handyman');
    const booking = await addBooking(customer.id, shop.id);

    const first = await postReview(booking, goodReview, customer.headers);
    const second = await postReview(
      booking,
      reviewBody([1, 1, 1, 1, 1], 'The provider arrived late and the problem was not fixed.'),
      customer.headers,
    );

    expect(first.status).toBe(201);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('REVIEW_EXISTS');

    const rows = await savedReviews(booking);
    expect(rows).toHaveLength(1);
    expect(rows[0].review_text).toBe('Arrived on time and fixed the leaking tap.');
    expect(await storedRating(shop.id)).toEqual({ average: 5, count: 1 });
  });

  test('keeps one review when five requests arrive together', async () => {
    const shop = await addProvider('Ava Johnson', 'Johnson Repairs');
    const booking = await addBooking(customer.id, shop.id);
    const bodies = [1, 2, 3, 4, 5].map((score) => (
      reviewBody([score, score, score, score, score], `Review attempt ${score}.`)
    ));

    const responses = await Promise.all(
      bodies.map((body) => postReview(booking, body, customer.headers)),
    );

    const created = responses.filter((response) => response.status === 201);
    const rejected = responses.filter((response) => response.status === 409);
    expect(created).toHaveLength(1);
    expect(rejected).toHaveLength(4);
    rejected.forEach((response) => expect(response.body.error.code).toBe('REVIEW_EXISTS'));

    const rows = await savedReviews(booking);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(created[0].body.review.id);

    const winner = created[0].body.review.overallRating;
    expect(await storedRating(shop.id)).toEqual({ average: winner, count: 1 });

    const summary = await request(app).get(`/api/v1/providers/${shop.id}/rating-summary`);
    expect(summary.body.ratingSummary.reviewCount).toBe(1);
    expect(summary.body.ratingSummary.averages.overall).toBe(winner);

    const interactions = await db.query(
      `SELECT COUNT(*)::int AS count FROM ${schema}.user_interactions
       WHERE interaction_type = 'review' AND provider_id = $1`,
      [shop.id],
    );
    expect(interactions.rows[0].count).toBe(1);
  });
});

describe('review input validation', () => {
  let booking;

  beforeAll(async () => {
    booking = await addBooking(customer.id, provider.id);
  });

  const ratingFields = [
    'overallRating',
    'serviceQualityRating',
    'communicationRating',
    'priceSatisfactionRating',
    'punctualityRating',
  ];

  test.each(ratingFields)('accepts only whole numbers from 1 to 5 for %s', async (field) => {
    for (const value of [0, 6, 4.5, '5', null]) {
      const response = await postReview(booking, { ...goodReview, [field]: value }, customer.headers);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }

    const missing = { ...goodReview };
    delete missing[field];
    const response = await postReview(booking, missing, customer.headers);
    expect(response.status).toBe(400);

    expect(await savedReviews(booking)).toHaveLength(0);
  });

  test('rejects unknown fields', async () => {
    const response = await postReview(booking, { ...goodReview, customerId: otherCustomer.id }, customer.headers);

    expect(response.status).toBe(400);
    expect(await savedReviews(booking)).toHaveLength(0);
  });

  test.each([
    ['an empty string', ''],
    ['only spaces', '   '],
    ['5001 characters', 'a'.repeat(5001)],
  ])('rejects review text with %s', async (_label, reviewText) => {
    const response = await postReview(booking, { ...goodReview, reviewText }, customer.headers);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(await savedReviews(booking)).toHaveLength(0);
  });

  test('saves a rating-only review when the text is left out', async () => {
    const ratingOnly = await addBooking(customer.id, provider.id);

    const response = await postReview(ratingOnly, reviewBody([4, 4, 4, 4, 4]), customer.headers);

    expect(response.status).toBe(201);
    expect(response.body.review.reviewText).toBeNull();
    expect((await savedReviews(ratingOnly))[0].review_text).toBeNull();
  });

  test('saves a rating-only review when the text is null', async () => {
    const ratingOnly = await addBooking(customer.id, provider.id);

    const response = await postReview(ratingOnly, reviewBody([4, 4, 4, 4, 4], null), customer.headers);

    expect(response.status).toBe(201);
    expect(response.body.review.reviewText).toBeNull();
    expect((await savedReviews(ratingOnly))[0].review_text).toBeNull();
  });

  test('trims spaces around the review text', async () => {
    const trimmed = await addBooking(customer.id, provider.id);

    const response = await postReview(
      trimmed,
      reviewBody([4, 4, 4, 4, 4], '  Quick and tidy work.  '),
      customer.headers,
    );

    expect(response.status).toBe(201);
    expect((await savedReviews(trimmed))[0].review_text).toBe('Quick and tidy work.');
  });

  test('accepts review text of exactly 5000 characters', async () => {
    const longText = await addBooking(customer.id, provider.id);

    const response = await postReview(
      longText,
      reviewBody([4, 4, 4, 4, 4], 'a'.repeat(5000)),
      customer.headers,
    );

    expect(response.status).toBe(201);
    expect((await savedReviews(longText))[0].review_text).toHaveLength(5000);
  });
});

describe('reading the review of a booking', () => {
  let booking;
  let review;

  beforeAll(async () => {
    booking = await addBooking(customer.id, provider.id);
    const response = await postReview(booking, goodReview, customer.headers);
    review = response.body.review;
  });

  test('lets the customer, the booking provider and an admin read it', async () => {
    for (const user of [customer, provider, admin]) {
      const response = await getBookingReview(booking, user.headers);
      expect(response.status).toBe(200);
      expect(response.body.review.id).toBe(review.id);
    }
  });

  test('rejects another customer and another provider', async () => {
    for (const user of [otherCustomer, otherProvider]) {
      const response = await getBookingReview(booking, user.headers);
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN');
    }
  });

  test('rejects an anonymous request', async () => {
    const response = await getBookingReview(booking);

    expect(response.status).toBe(401);
  });

  test('returns 404 when the booking has no review yet', async () => {
    const notReviewed = await addBooking(customer.id, provider.id);

    const response = await getBookingReview(notReviewed, customer.headers);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('REVIEW_NOT_FOUND');
  });

  test('returns 404 for an unknown booking', async () => {
    const response = await getBookingReview('00000000-0000-4000-8000-000000000000', admin.headers);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('BOOKING_NOT_FOUND');
  });
});

describe('provider ratings and review list', () => {
  let ratedProvider;
  let nearbyProvider;
  let newProvider;

  // Different averages help catch mixed-up rating fields.
  const ratedReviews = [
    [[5, 5, 5, 4, 5], 'Arrived on time and fixed the leaking tap.'],
    [[5, 5, 5, 3, 5], undefined],
    [[4, 5, 4, 4, 5], null],
    [[4, 4, 5, 3, 4], 'The repair was fine, but the price was higher than expected.'],
    [[3, 3, 4, 2, 3], 'Okay job, but I had to call twice.'],
    [[1, 1, 2, 1, 2], 'The provider arrived late and the problem was not fixed.'],
  ];

  beforeAll(async () => {
    ratedProvider = await addProvider('Mia Thompson', 'Thompson Home Services');
    nearbyProvider = await addProvider('Jack White', 'White Garden Care');
    newProvider = await addProvider('Grace Lee', 'Lee Cleaning');

    for (const [index, [scores, reviewText]] of ratedReviews.entries()) {
      const reviewer = index % 2 === 0 ? customer : otherCustomer;
      const booking = await addBooking(reviewer.id, ratedProvider.id);
      const response = await postReview(booking, reviewBody(scores, reviewText), reviewer.headers);
      expect(response.status).toBe(201);
    }

    const booking = await addBooking(customer.id, nearbyProvider.id);
    await postReview(booking, reviewBody([2, 2, 2, 2, 2], 'Not great this time.'), customer.headers);
  });

  test('returns the provider rating averages', async () => {
    const response = await request(app).get(`/api/v1/providers/${ratedProvider.id}/rating-summary`);

    expect(response.status).toBe(200);
    expect(response.body.ratingSummary).toMatchObject({
      providerId: ratedProvider.id,
      reviewCount: 6,
      averages: {
        overall: 3.67,
        serviceQuality: 3.83,
        communication: 4.17,
        priceSatisfaction: 2.83,
        punctuality: 4,
      },
      distribution: { 5: 2, 4: 2, 3: 1, 2: 0, 1: 1 },
    });

    const latest = await db.query(
      `SELECT MAX(created_at) AS latest FROM ${schema}.reviews WHERE provider_id = $1`,
      [ratedProvider.id],
    );
    expect(new Date(response.body.ratingSummary.lastReviewedAt)).toEqual(latest.rows[0].latest);
  });

  test('matches the rating stored on the provider', async () => {
    expect(await storedRating(ratedProvider.id)).toEqual({ average: 3.67, count: 6 });
  });

  test('only counts reviews for the requested provider', async () => {
    const response = await request(app).get(`/api/v1/providers/${nearbyProvider.id}/rating-summary`);

    expect(response.body.ratingSummary).toMatchObject({
      reviewCount: 1,
      averages: {
        overall: 2,
        serviceQuality: 2,
        communication: 2,
        priceSatisfaction: 2,
        punctuality: 2,
      },
      distribution: { 5: 0, 4: 0, 3: 0, 2: 1, 1: 0 },
    });
  });

  test('returns empty results for a provider with no reviews', async () => {
    const summary = await request(app).get(`/api/v1/providers/${newProvider.id}/rating-summary`);
    expect(summary.status).toBe(200);
    expect(summary.body.ratingSummary).toEqual({
      providerId: newProvider.id,
      reviewCount: 0,
      averages: {
        overall: null,
        serviceQuality: null,
        communication: null,
        priceSatisfaction: null,
        punctuality: null,
      },
      distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
      lastReviewedAt: null,
    });

    // The provider table keeps 0 rather than null for "no reviews".
    expect(await storedRating(newProvider.id)).toEqual({ average: 0, count: 0 });

    const list = await request(app).get(`/api/v1/providers/${newProvider.id}/reviews`);
    expect(list.status).toBe(200);
    expect(list.body).toEqual({
      reviews: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
  });

  test('returns 404 for an unknown provider', async () => {
    const unknown = '00000000-0000-4000-8000-000000000000';

    const summary = await request(app).get(`/api/v1/providers/${unknown}/rating-summary`);
    const list = await request(app).get(`/api/v1/providers/${unknown}/reviews`);

    expect(summary.status).toBe(404);
    expect(summary.body.error.code).toBe('PROVIDER_NOT_FOUND');
    expect(list.status).toBe(404);
  });

  test('pages through reviews newest first', async () => {
    const url = `/api/v1/providers/${ratedProvider.id}/reviews`;
    const page1 = await request(app).get(url).query({ page: 1, limit: 4 });
    const page2 = await request(app).get(url).query({ page: 2, limit: 4 });

    expect(page1.status).toBe(200);
    expect(page1.body.reviews).toHaveLength(4);
    expect(page1.body.pagination).toEqual({ page: 1, limit: 4, total: 6, totalPages: 2 });
    expect(page2.body.reviews).toHaveLength(2);
    expect(page2.body.pagination).toEqual({ page: 2, limit: 4, total: 6, totalPages: 2 });

    const expected = await db.query(
      `SELECT id FROM ${schema}.reviews WHERE provider_id = $1 ORDER BY created_at DESC, id DESC`,
      [ratedProvider.id],
    );
    const listed = [...page1.body.reviews, ...page2.body.reviews].map((review) => review.id);
    expect(listed).toEqual(expected.rows.map((row) => row.id));
  });

  test('orders reviews with the same time by id', async () => {
    const shop = await addProvider('Lucas Green', 'Green Painting');
    for (const reviewer of [customer, otherCustomer, customer]) {
      const booking = await addBooking(reviewer.id, shop.id);
      await postReview(booking, reviewBody([4, 4, 4, 4, 4], 'Good work and easy to book.'), reviewer.headers);
    }
    // The API sets created_at itself, so give the three reviews the same time here.
    await db.query(
      `UPDATE ${schema}.reviews SET created_at = '2026-10-01T09:00:00Z' WHERE provider_id = $1`,
      [shop.id],
    );

    const listed = [];
    for (const page of [1, 2, 3]) {
      const response = await request(app)
        .get(`/api/v1/providers/${shop.id}/reviews`)
        .query({ page, limit: 1 });
      expect(response.body.reviews).toHaveLength(1);
      listed.push(response.body.reviews[0].id);
    }

    const ids = await db.query(`SELECT id FROM ${schema}.reviews WHERE provider_id = $1`, [shop.id]);
    const byIdDescending = ids.rows.map((row) => row.id).sort().reverse();
    expect(listed).toEqual(byIdDescending);
  });

  test('rejects invalid page and limit values', async () => {
    const url = `/api/v1/providers/${ratedProvider.id}/reviews`;

    for (const query of [{ page: 0 }, { limit: 0 }, { limit: 101 }, { page: 'two' }]) {
      const response = await request(app).get(url).query(query);
      expect(response.status).toBe(400);
    }
  });

  test('returns an empty page past the end', async () => {
    const response = await request(app)
      .get(`/api/v1/providers/${ratedProvider.id}/reviews`)
      .query({ page: 3, limit: 4 });

    expect(response.status).toBe(200);
    expect(response.body.reviews).toEqual([]);
  });

  describe('known issues', () => {
    let publicReviews;
    let pastEnd;

    // Setup errors must fail normally, outside test.failing.
    beforeAll(async () => {
      const url = `/api/v1/providers/${ratedProvider.id}/reviews`;
      const saved = await db.query(
        `SELECT COUNT(*)::int AS count FROM ${schema}.reviews WHERE provider_id = $1`,
        [ratedProvider.id],
      );
      expect(saved.rows[0].count).toBe(6);

      const page1 = await request(app).get(url).query({ page: 1, limit: 4 });
      expect(page1.status).toBe(200);
      expect(page1.body.reviews).toHaveLength(4);
      page1.body.reviews.forEach((review) => expect(review.providerId).toBe(ratedProvider.id));
      publicReviews = page1.body.reviews;

      const page3 = await request(app).get(url).query({ page: 3, limit: 4 });
      expect(page3.status).toBe(200);
      expect(page3.body.reviews).toEqual([]);
      expect(page3.body.pagination).toMatchObject({ page: 3, limit: 4 });
      pastEnd = page3.body.pagination;
    });

    // Fixed: the public list reuses the full review mapping.
    test('public review list hides customerId and bookingId', () => {
      for (const review of publicReviews) {
        expect(review).not.toHaveProperty('customerId');
        expect(review).not.toHaveProperty('bookingId');
      }
    });

    // Fixed: total is read from the returned rows, so it is 0 past the last page.
    test('keeps the total when the page is past the end', () => {
      expect(pastEnd.total).toBe(6);
      expect(pastEnd.totalPages).toBe(2);
    });
  });
});
