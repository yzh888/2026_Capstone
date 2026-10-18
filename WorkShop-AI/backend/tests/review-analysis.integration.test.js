const http = require('node:http');
const { dropTestSchema, installTestSchema, testSchema } = require('./helpers/test-schema');

process.env.REVIEW_ANALYSIS_ENABLED = 'true';
process.env.REVIEW_ANALYSIS_SERVICE_URL = 'http://review-analysis.test/analyse';
process.env.REVIEW_ANALYSIS_RISK_THRESHOLD = '0.7';
process.env.REVIEW_ANALYSIS_RISK_POLICY_VERSION = 'example-policy-1';

const request = require('supertest');
const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool, getPool, withTransaction } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');
const { createReviewAnalysisWorker } = require('../src/jobs/review-analysis');
const repository = require('../src/repositories/review-analysis.repository');
const supportRepository = require('../src/repositories/support.repository');
const { MAX_RESPONSE_BYTES } = require('../src/services/ai-review-client.service');
const service = require('../src/services/review-analysis.service');
const { createTokenPair } = require('../src/services/token.service');

jest.setTimeout(60_000);

// Test-side SQL always names the temporary schema explicitly.
const ANALYSES = `"${testSchema}".review_analyses`;
const WORKER_CONFIG = {
  batchSize: 10,
  leaseMs: 60_000,
  pollIntervalMs: 60_000,
  riskThreshold: 0.7,
  riskPolicyVersion: 'example-policy-1',
};
const quietLogger = { error: jest.fn() };

let db;
let locationId;
let sequence = 0;
let publicTableBefore;
let adminUserId;

function adminDatabaseConfig() {
  const config = { ...getDatabaseConfig() };
  delete config.options;
  return config;
}

async function insertUser(label) {
  sequence += 1;
  const email = `${label}-${sequence}@review-analysis.test`;
  const result = await db.query(
    'INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id',
    [email, `${label} ${sequence}`],
  );
  return result.rows[0].id;
}

async function insertProvider(label) {
  const userId = await insertUser(label);
  const result = await db.query(
    `INSERT INTO providers (user_id, business_name, verification_status)
     VALUES ($1, $2, 'verified') RETURNING id`,
    [userId, `${label} ${sequence} Services`],
  );
  return result.rows[0].id;
}

async function completedBooking(customerId, providerId) {
  const serviceRequest = await db.query(
    `INSERT INTO service_requests (customer_id, location_id, raw_query)
     VALUES ($1, $2, 'Synthetic repair request') RETURNING id`,
    [customerId, locationId],
  );
  const quote = await db.query(
    `INSERT INTO quotes (service_request_id, provider_id, amount_minor, currency, status)
     VALUES ($1, $2, 10000, 'TRY', 'accepted') RETURNING id`,
    [serviceRequest.rows[0].id, providerId],
  );
  const booking = await db.query(
    `INSERT INTO bookings
       (customer_id, provider_id, service_request_id, quote_id, location_id,
        starts_at, ends_at, agreed_price_minor, currency, status)
     VALUES ($1, $2, $3, $4, $5, NOW() - INTERVAL '3 hours', NOW() - INTERVAL '2 hours',
             10000, 'TRY', 'completed')
     RETURNING id`,
    [customerId, providerId, serviceRequest.rows[0].id, quote.rows[0].id, locationId],
  );
  return { id: booking.rows[0].id, customerId, providerId };
}

function ratings(reviewText) {
  return {
    overallRating: 5,
    reviewText,
    serviceQualityRating: 5,
    communicationRating: 4,
    priceSatisfactionRating: 4,
    punctualityRating: 5,
  };
}

// The intended Member A hook: the review and its pending task are written in
// the same transaction with the same client.
async function createReviewWithTask(booking, reviewText = 'Synthetic review text for testing.') {
  return withTransaction(async (client) => {
    const review = await supportRepository.createReview(booking, ratings(reviewText), client);
    await service.enqueueReviewAnalysis(review.id, client);
    return review;
  });
}

async function newReviewWithTask(reviewText) {
  const providerId = await insertProvider('provider');
  const customerId = await insertUser('customer');
  const booking = await completedBooking(customerId, providerId);
  return createReviewWithTask(booking, reviewText);
}

async function insertReviewAt(booking, createdAt, reviewText = 'Synthetic timed review.') {
  const result = await db.query(
    `INSERT INTO reviews
       (booking_id, customer_id, provider_id, overall_rating, review_text,
        service_quality_rating, communication_rating, price_satisfaction_rating,
        punctuality_rating, created_at)
     VALUES ($1, $2, $3, 4, $4, 4, 4, 4, 4, $5)
     RETURNING id`,
    [booking.id, booking.customerId, booking.providerId, reviewText, createdAt],
  );
  return result.rows[0].id;
}

async function taskRow(reviewId) {
  const result = await db.query(`SELECT * FROM ${ANALYSES} WHERE review_id = $1`, [reviewId]);
  return result.rows[0];
}

async function makeAllDue() {
  await db.query(`UPDATE ${ANALYSES} SET next_attempt_at = NOW() WHERE status = 'pending'`);
}

function analysisFor(payload, overrides = {}) {
  return {
    contractVersion: '1.0',
    reviewId: payload.reviewId,
    sentiment: 'positive',
    sentimentScore: 0.9,
    complaints: [],
    strengths: ['punctuality'],
    fakeRiskScore: 0.1,
    suspicious: false,
    suspiciousReasons: [],
    modelVersion: 'mock-review-analysis',
    ...overrides,
  };
}

function retryableError(code) {
  return Object.assign(new Error(code), { code, retryable: true });
}

function worker(analyze) {
  return createReviewAnalysisWorker({ config: WORKER_CONFIG, analyze, logger: quietLogger });
}

function bearer(roles, userId = adminUserId) {
  const { accessToken } = createTokenPair({ id: userId, roles }).response;
  return { Authorization: `Bearer ${accessToken}` };
}

// Read-only fingerprint of a public.review_analyses table, if one exists.
async function publicTableSnapshot() {
  const existing = await db.query(`SELECT to_regclass('public.review_analyses') IS NOT NULL AS exists`);
  if (!existing.rows[0].exists) return { exists: false };

  const content = await db.query(
    `SELECT COUNT(*)::int AS row_count,
            md5(COALESCE(string_agg(t::text, '|' ORDER BY t::text), '')) AS fingerprint
     FROM public.review_analyses t`,
  );
  return { exists: true, ...content.rows[0] };
}

async function schemaUsedFor(connection) {
  const result = await connection.query(
    `SELECT n.nspname AS schema_name
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.oid = to_regclass('review_analyses')`,
  );
  return result.rows[0]?.schema_name ?? null;
}

beforeAll(async () => {
  await installTestSchema();
  db = new Client(adminDatabaseConfig());
  await db.connect();
  await db.query(`SET search_path TO "${testSchema}", public`);
  publicTableBefore = await publicTableSnapshot();

  // Stop before any test runs if unqualified names used by the application
  // could reach a table outside the temporary schema.
  for (const connection of [db, getPool()]) {
    const schema = await schemaUsedFor(connection);
    if (schema !== testSchema) {
      throw new Error(`review_analyses resolved to schema ${schema}, not the temporary test schema.`);
    }
  }

  const location = await db.query(
    `INSERT INTO locations (country_code, city, latitude, longitude)
     VALUES ('TR', 'Istanbul', 41.0082, 28.9784) RETURNING id`,
  );
  locationId = location.rows[0].id;

  adminUserId = await insertUser('admin');
  const assignedRole = await db.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE code = 'admin'
     RETURNING role_id`,
    [adminUserId],
  );
  if (assignedRole.rowCount !== 1) {
    throw new Error('The test admin role was not seeded.');
  }
});

beforeEach(async () => {
  await db.query(`DELETE FROM ${ANALYSES}`);
});

afterAll(async () => {
  if (db) await db.end();
  await closePool();
  await dropTestSchema();
});

test('the migrated table and every test connection use the temporary schema', async () => {
  const created = await db.query('SELECT to_regclass($1) IS NOT NULL AS exists', [ANALYSES]);

  expect(testSchema).toMatch(/^workshop_ai_test_/);
  expect(created.rows[0].exists).toBe(true);
  await expect(schemaUsedFor(db)).resolves.toBe(testSchema);
  await expect(schemaUsedFor(getPool())).resolves.toBe(testSchema);
});

describe('enqueueing inside the review transaction', () => {
  test('saves the review and a pending task with the stored input', async () => {
    const review = await newReviewWithTask('Synthetic review: tidy work and clear updates.');
    const task = await taskRow(review.id);

    expect(task.status).toBe('pending');
    expect(task.attempt_count).toBe(0);
    expect(task.input_payload).toEqual({
      contractVersion: '1.0',
      reviewId: review.id,
      reviewText: 'Synthetic review: tidy work and clear updates.',
      ratings: { overall: 5, serviceQuality: 5, communication: 4, priceSatisfaction: 4, punctuality: 5 },
      signals: {
        minutesAfterBookingCompletion: null,
        reviewerPreviousReviewCount: 0,
        providerReviewsLast24Hours: 0,
      },
    });
  });

  test('rolls back both rows when the transaction fails after enqueueing', async () => {
    const booking = await completedBooking(await insertUser('customer'), await insertProvider('provider'));

    await expect(
      withTransaction(async (client) => {
        const review = await supportRepository.createReview(booking, ratings('Synthetic text.'), client);
        await service.enqueueReviewAnalysis(review.id, client);
        throw new Error('later step failed');
      }),
    ).rejects.toThrow('later step failed');

    const reviews = await db.query('SELECT COUNT(*)::int AS total FROM reviews WHERE booking_id = $1', [booking.id]);
    const tasks = await db.query(`SELECT COUNT(*)::int AS total FROM ${ANALYSES}`);
    expect(reviews.rows[0].total).toBe(0);
    expect(tasks.rows[0].total).toBe(0);
  });

  test('rolls back the review when the task insert itself fails', async () => {
    const booking = await completedBooking(await insertUser('customer'), await insertProvider('provider'));
    const insertFailure = new Error('task insert failed');

    await expect(
      withTransaction(async (client) => {
        const review = await supportRepository.createReview(booking, ratings('Synthetic text.'), client);
        const failingClient = {
          query: (text, values) =>
            text.includes('INSERT INTO review_analyses') ? Promise.reject(insertFailure) : client.query(text, values),
        };
        await service.enqueueReviewAnalysis(review.id, failingClient);
      }),
    ).rejects.toBe(insertFailure);

    const reviews = await db.query('SELECT COUNT(*)::int AS total FROM reviews WHERE booking_id = $1', [booking.id]);
    expect(reviews.rows[0].total).toBe(0);
  });

  test('marks a rating-only review as skipped and never sends it', async () => {
    const review = await newReviewWithTask(null);
    const task = await taskRow(review.id);

    expect(task).toMatchObject({ status: 'skipped', skip_reason: 'NO_REVIEW_TEXT', input_payload: null });
    expect(task.sentiment).toBeNull();
    expect(task.fake_risk_score).toBeNull();

    const analyze = jest.fn();
    await expect(worker(analyze).runOnce()).resolves.toEqual({ claimed: 0, outcomes: [] });
    expect(analyze).not.toHaveBeenCalled();
  });

  test('repeated enqueueing keeps the existing completed result', async () => {
    const review = await newReviewWithTask('Synthetic review for duplicate enqueue.');
    await worker(async (payload) => analysisFor(payload)).runOnce();
    const before = await taskRow(review.id);

    const again = await service.enqueueReviewAnalysis(review.id);
    const after = await taskRow(review.id);

    expect(again.outcome).toBe('existing');
    expect(before.status).toBe('completed');
    expect(after).toEqual(before);
  });

  test('two concurrent enqueue calls create one task', async () => {
    const review = await newReviewWithTask(null);
    await db.query(`DELETE FROM ${ANALYSES}`);

    const results = await Promise.all([
      service.enqueueReviewAnalysis(review.id),
      service.enqueueReviewAnalysis(review.id),
    ]);

    const tasks = await db.query(`SELECT COUNT(*)::int AS total FROM ${ANALYSES} WHERE review_id = $1`, [review.id]);
    expect(tasks.rows[0].total).toBe(1);
    expect(results.map((result) => result.outcome).sort()).toEqual(['created', 'existing']);
  });
});

describe('behaviour signals', () => {
  test('exclude the review itself, later reviews and reviews with the same timestamp', async () => {
    const provider = await insertProvider('signals');
    const otherProvider = await insertProvider('signals-other');
    const customer = await insertUser('signals-customer');
    const otherCustomer = await insertUser('signals-other-customer');
    const cutoff = new Date('2026-09-15T12:00:00.000Z');
    const at = (hours) => new Date(cutoff.getTime() + hours * 3600 * 1000);

    await insertReviewAt(await completedBooking(customer, otherProvider), at(-48));
    await insertReviewAt(await completedBooking(customer, otherProvider), cutoff);
    await insertReviewAt(await completedBooking(customer, otherProvider), at(1));
    await insertReviewAt(await completedBooking(otherCustomer, provider), at(-1));
    await insertReviewAt(await completedBooking(otherCustomer, provider), at(-24));
    await insertReviewAt(await completedBooking(otherCustomer, provider), at(-25));
    await insertReviewAt(await completedBooking(otherCustomer, provider), cutoff);
    await insertReviewAt(await completedBooking(otherCustomer, provider), at(2));
    const target = await insertReviewAt(await completedBooking(customer, provider), cutoff);

    await service.enqueueReviewAnalysis(target);
    const task = await taskRow(target);

    expect(task.input_payload.signals).toEqual({
      minutesAfterBookingCompletion: null,
      reviewerPreviousReviewCount: 1,
      providerReviewsLast24Hours: 2,
    });
  });
});

describe('worker processing', () => {
  test('completes a task, applies the configured threshold and clears an earlier error', async () => {
    const review = await newReviewWithTask('Synthetic review that will be analysed.');
    const analyze = jest
      .fn()
      .mockRejectedValueOnce(retryableError('TIMEOUT'))
      .mockImplementationOnce(async (payload) =>
        analysisFor(payload, { fakeRiskScore: 0.75, suspicious: false, suspiciousReasons: ['example reason'] }),
      );
    const analysisWorker = worker(analyze);

    await expect(analysisWorker.runOnce()).resolves.toEqual({ claimed: 1, outcomes: ['retry'] });
    const retried = await taskRow(review.id);
    expect(retried).toMatchObject({ status: 'pending', attempt_count: 1, last_error_code: 'TIMEOUT', claim_token: null });
    expect(retried.next_attempt_at.getTime()).toBeGreaterThan(Date.now());

    await makeAllDue();
    await expect(analysisWorker.runOnce()).resolves.toEqual({ claimed: 1, outcomes: ['completed'] });

    const completed = await taskRow(review.id);
    expect(completed).toMatchObject({
      status: 'completed',
      attempt_count: 2,
      sentiment: 'positive',
      is_suspicious: true,
      service_reported_suspicious: false,
      suspicious_reasons: ['example reason'],
      model_version: 'mock-review-analysis',
      risk_policy_version: 'example-policy-1',
      last_error_code: null,
      claim_token: null,
      lease_expires_at: null,
    });
    expect(Number(completed.sentiment_score)).toBe(0.9);
    expect(Number(completed.fake_risk_score)).toBe(0.75);
    expect(Number(completed.risk_threshold)).toBe(0.7);
    expect(completed.analyzed_at).toBeInstanceOf(Date);
    expect(analyze.mock.calls[1][0]).toEqual(analyze.mock.calls[0][0]);
  });

  test('stops after three attempts and leaves the task failed', async () => {
    const review = await newReviewWithTask('Synthetic review for exhaustion.');
    const analyze = jest.fn().mockRejectedValue(retryableError('SERVICE_UNAVAILABLE'));
    const analysisWorker = worker(analyze);

    await analysisWorker.runOnce();
    await makeAllDue();
    await analysisWorker.runOnce();
    await makeAllDue();
    await expect(analysisWorker.runOnce()).resolves.toEqual({ claimed: 1, outcomes: ['failed'] });
    await makeAllDue();
    await expect(analysisWorker.runOnce()).resolves.toEqual({ claimed: 0, outcomes: [] });

    expect(analyze).toHaveBeenCalledTimes(3);
    expect(await taskRow(review.id)).toMatchObject({
      status: 'failed',
      attempt_count: 3,
      last_error_code: 'SERVICE_UNAVAILABLE',
      claim_token: null,
    });
  });

  test('fails an invalid response without saving any result fields', async () => {
    const review = await newReviewWithTask('Synthetic review with an invalid response.');
    await worker(async (payload) => analysisFor(payload, { fakeRiskScore: 1.7 })).runOnce();

    expect(await taskRow(review.id)).toMatchObject({
      status: 'failed',
      attempt_count: 1,
      last_error_code: 'INVALID_RESPONSE',
      sentiment: null,
      fake_risk_score: null,
    });
  });

  test('concurrent claims never return the same task', async () => {
    for (let index = 0; index < 6; index += 1) {
      await newReviewWithTask(`Synthetic concurrent review ${index}.`);
    }
    const options = { limit: 4, leaseMs: 60_000, maxAttempts: service.MAX_ATTEMPTS };

    const [first, second] = await Promise.all([
      repository.claimDueTasks(options),
      repository.claimDueTasks(options),
    ]);
    const claimedIds = [...first, ...second].map((task) => task.id);
    const tokens = [...first, ...second].map((task) => task.claimToken);

    expect(claimedIds).toHaveLength(6);
    expect(new Set(claimedIds).size).toBe(6);
    expect(new Set(tokens).size).toBe(6);
  });

  test('recovers a task whose lease expired and ignores the old claim', async () => {
    const review = await newReviewWithTask('Synthetic review for lease recovery.');
    const options = { limit: 1, leaseMs: 60_000, maxAttempts: service.MAX_ATTEMPTS };

    const [firstClaim] = await repository.claimDueTasks(options);
    await expect(repository.claimDueTasks(options)).resolves.toEqual([]);

    await db.query(`UPDATE ${ANALYSES} SET lease_expires_at = NOW() - INTERVAL '1 second' WHERE id = $1`, [firstClaim.id]);
    const [secondClaim] = await repository.claimDueTasks(options);

    expect(secondClaim.id).toBe(firstClaim.id);
    expect(secondClaim.attemptCount).toBe(2);
    expect(secondClaim.claimToken).not.toBe(firstClaim.claimToken);

    const result = {
      sentiment: 'neutral',
      sentimentScore: 0.5,
      complaints: [],
      strengths: [],
      fakeRiskScore: 0.2,
      isSuspicious: false,
      serviceReportedSuspicious: false,
      suspiciousReasons: [],
      modelVersion: 'mock-review-analysis',
      riskThreshold: 0.7,
      riskPolicyVersion: 'example-policy-1',
    };
    await expect(repository.completeTask(firstClaim.id, firstClaim.claimToken, result)).resolves.toBe(false);
    await expect(repository.failTask(firstClaim.id, firstClaim.claimToken, 'TIMEOUT')).resolves.toBe(false);
    expect(await taskRow(review.id)).toMatchObject({ status: 'processing', claim_token: secondClaim.claimToken });

    await expect(repository.completeTask(secondClaim.id, secondClaim.claimToken, result)).resolves.toBe(true);
  });

  test('fails an expired task that has no attempts left instead of leaving it processing', async () => {
    const review = await newReviewWithTask('Synthetic review for an exhausted lease.');
    await db.query(
      `UPDATE ${ANALYSES}
       SET status = 'processing', attempt_count = 3, claim_token = gen_random_uuid(),
           lease_expires_at = NOW() - INTERVAL '1 second'
       WHERE review_id = $1`,
      [review.id],
    );

    const analyze = jest.fn();
    await expect(worker(analyze).runOnce()).resolves.toEqual({ claimed: 0, outcomes: [] });

    expect(analyze).not.toHaveBeenCalled();
    expect(await taskRow(review.id)).toMatchObject({
      status: 'failed',
      last_error_code: 'LEASE_EXPIRED',
      claim_token: null,
      lease_expires_at: null,
    });
  });

  test('a late response from an older attempt does not overwrite the newer result', async () => {
    const review = await newReviewWithTask('Synthetic review for a stale response.');
    let releaseOldResponse;
    let oldCallStarted;
    const oldCall = new Promise((resolve) => {
      oldCallStarted = resolve;
    });
    const slowWorker = worker(
      (payload) =>
        new Promise((resolve) => {
          oldCallStarted();
          releaseOldResponse = () => resolve(analysisFor(payload, { sentiment: 'positive' }));
        }),
    );

    const slowRun = slowWorker.runOnce();
    await oldCall;
    await db.query(`UPDATE ${ANALYSES} SET lease_expires_at = NOW() - INTERVAL '1 second' WHERE review_id = $1`, [review.id]);

    await expect(
      worker(async (payload) => analysisFor(payload, { sentiment: 'negative', fakeRiskScore: 0.3 })).runOnce(),
    ).resolves.toEqual({ claimed: 1, outcomes: ['completed'] });

    releaseOldResponse();
    await expect(slowRun).resolves.toEqual({ claimed: 1, outcomes: ['stale'] });
    expect(await taskRow(review.id)).toMatchObject({ status: 'completed', sentiment: 'negative', attempt_count: 2 });
  });

  test('shutdown cancels the in-flight request and returns the task to pending', async () => {
    const review = await newReviewWithTask('Synthetic review during shutdown.');
    let callStarted;
    const started = new Promise((resolve) => {
      callStarted = resolve;
    });
    const analysisWorker = worker(
      (_payload, { signal }) =>
        new Promise((_resolve, reject) => {
          callStarted();
          signal.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { code: 'CANCELLED', retryable: true })));
        }),
    );

    const run = analysisWorker.runOnce();
    await started;
    await analysisWorker.stop();

    await expect(run).resolves.toEqual({ claimed: 1, outcomes: ['released'] });
    expect(await taskRow(review.id)).toMatchObject({
      status: 'pending',
      attempt_count: 0,
      last_error_code: 'WORKER_SHUTDOWN',
      claim_token: null,
    });
    expect(analysisWorker.hasScheduledRun()).toBe(false);
  });

  test('with the real HTTP client, stores a valid result and fails redirects and oversized bodies once', async () => {
    const behaviour = new Map();
    const paths = [];
    const fakeService = http.createServer((request, response) => {
      paths.push(request.url);
      let raw = '';
      request.on('data', (chunk) => {
        raw += chunk;
      });
      request.on('end', () => {
        const payload = JSON.parse(raw);
        const kind = behaviour.get(payload.reviewId);
        if (kind === 'redirect') {
          response.writeHead(307, { Location: '/elsewhere' });
          response.end();
          return;
        }
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(kind === 'oversized' ? ' '.repeat(MAX_RESPONSE_BYTES + 1) : JSON.stringify(analysisFor(payload)));
      });
    });
    await new Promise((resolve) => fakeService.listen(0, '127.0.0.1', resolve));

    try {
      const valid = await newReviewWithTask('Synthetic review for the HTTP client.');
      const redirected = await newReviewWithTask('Synthetic review that meets a redirect.');
      const oversized = await newReviewWithTask('Synthetic review that gets an oversized answer.');
      behaviour.set(redirected.id, 'redirect');
      behaviour.set(oversized.id, 'oversized');

      const httpWorker = createReviewAnalysisWorker({
        config: {
          ...WORKER_CONFIG,
          serviceUrl: `http://127.0.0.1:${fakeService.address().port}/analyse`,
          timeoutMs: 5000,
        },
        logger: quietLogger,
      });
      await expect(httpWorker.runOnce()).resolves.toMatchObject({ claimed: 3 });

      expect(await taskRow(valid.id)).toMatchObject({ status: 'completed', attempt_count: 1 });
      expect(await taskRow(redirected.id)).toMatchObject({
        status: 'failed',
        attempt_count: 1,
        last_error_code: 'REDIRECT_NOT_ALLOWED',
      });
      expect(await taskRow(oversized.id)).toMatchObject({
        status: 'failed',
        attempt_count: 1,
        last_error_code: 'RESPONSE_TOO_LARGE',
      });
      expect(paths).not.toContain('/elsewhere');
    } finally {
      fakeService.closeAllConnections();
      await new Promise((resolve) => fakeService.close(resolve));
    }
  });
});

describe('score precision', () => {
  async function analyseWithScores(riskThreshold, scores, overrides = {}) {
    const scoreByReview = new Map();
    for (const score of scores) {
      const review = await newReviewWithTask('Synthetic review for score precision.');
      scoreByReview.set(review.id, score);
    }
    const precisionWorker = createReviewAnalysisWorker({
      config: { ...WORKER_CONFIG, riskThreshold, riskPolicyVersion: 'example-policy-precision' },
      analyze: async (payload) =>
        analysisFor(payload, { fakeRiskScore: scoreByReview.get(payload.reviewId), ...overrides }),
      logger: quietLogger,
    });

    await expect(precisionWorker.runOnce()).resolves.toMatchObject({ claimed: scores.length });
    return [...scoreByReview.keys()];
  }

  async function storedDecisions() {
    const result = await db.query(
      `SELECT review_id, fake_risk_score, risk_threshold, is_suspicious,
              fake_risk_score >= risk_threshold AS recomputed
       FROM ${ANALYSES}
       WHERE status = 'completed'`,
    );
    return new Map(result.rows.map((row) => [row.review_id, row]));
  }

  test('keeps a score just below a four-decimal threshold instead of rounding it up', async () => {
    const [reviewId] = await analyseWithScores(0.7, [0.69996], { sentimentScore: 0.123456789 });

    const row = (await storedDecisions()).get(reviewId);
    expect(row.is_suspicious).toBe(false);
    expect(row.recomputed).toBe(false);
    expect(Number(row.fake_risk_score)).toBe(0.69996);
    expect(Number(row.risk_threshold)).toBe(0.7);

    await expect(service.getReviewAnalysis(reviewId)).resolves.toMatchObject({
      fakeRiskScore: 0.69996,
      sentimentScore: 0.123456789,
      riskThreshold: 0.7,
      isSuspicious: false,
    });
  });

  test('applies a threshold with more than four decimal places exactly', async () => {
    const reviewIds = await analyseWithScores(0.70005, [0.70004, 0.70005, 0.700051]);

    const stored = await storedDecisions();
    const rows = reviewIds.map((id) => stored.get(id));
    expect(rows.map((row) => row.is_suspicious)).toEqual([false, true, true]);
    expect(rows.map((row) => row.recomputed)).toEqual([false, true, true]);
    expect(rows.map((row) => Number(row.fake_risk_score))).toEqual([0.70004, 0.70005, 0.700051]);
    expect(rows.map((row) => Number(row.risk_threshold))).toEqual([0.70005, 0.70005, 0.70005]);
  });
});

describe('review analysis constraints', () => {
  async function reviewWithoutTask() {
    const booking = await completedBooking(await insertUser('constraint-customer'), await insertProvider('constraint'));
    return insertReviewAt(booking, new Date());
  }

  test.each([
    ['a skipped row without a reason', 'skipped', null, null],
    ['a skipped row with an unknown reason', 'skipped', 'OTHER_REASON', null],
    ['a pending row with a skip reason', 'pending', 'NO_REVIEW_TEXT', { reviewId: 'synthetic' }],
  ])('reject %s', async (_label, status, skipReason, payload) => {
    const reviewId = await reviewWithoutTask();

    await expect(
      db.query(
        `INSERT INTO ${ANALYSES} (review_id, status, skip_reason, contract_version, input_payload)
         VALUES ($1, $2, $3, '1.0', $4)`,
        [reviewId, status, skipReason, payload],
      ),
    ).rejects.toMatchObject({ code: '23514', constraint: 'review_analyses_skip_reason_check' });
    expect(await taskRow(reviewId)).toBeUndefined();
  });

  test('accept a skipped row with NO_REVIEW_TEXT', async () => {
    const reviewId = await reviewWithoutTask();

    await db.query(
      `INSERT INTO ${ANALYSES} (review_id, status, skip_reason, contract_version)
       VALUES ($1, 'skipped', 'NO_REVIEW_TEXT', '1.0')`,
      [reviewId],
    );
    expect(await taskRow(reviewId)).toMatchObject({ status: 'skipped', skip_reason: 'NO_REVIEW_TEXT' });
  });
});

describe('provider summary', () => {
  async function insertAnalysis(reviewId, fields) {
    const completed = fields.status === 'completed';
    await db.query(
      `INSERT INTO ${ANALYSES}
         (review_id, status, skip_reason, contract_version, input_payload, sentiment, sentiment_score,
          fake_risk_score, is_suspicious, model_version, risk_threshold, risk_policy_version,
          analyzed_at, claim_token, lease_expires_at)
       VALUES ($1, $2, $3, '1.0', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        reviewId,
        fields.status,
        fields.status === 'skipped' ? 'NO_REVIEW_TEXT' : null,
        fields.status === 'skipped' ? null : { reviewId },
        fields.sentiment || null,
        completed ? 0.8 : null,
        fields.fakeRiskScore ?? null,
        completed ? fields.fakeRiskScore >= 0.7 : null,
        completed ? 'mock-review-analysis' : null,
        completed ? 0.7 : null,
        completed ? 'example-policy-1' : null,
        completed ? new Date() : null,
        fields.status === 'processing' ? 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d' : null,
        fields.status === 'processing' ? new Date(Date.now() + 60_000) : null,
      ],
    );
  }

  async function providerWithReviews(count) {
    const providerId = await insertProvider('summary');
    const reviewIds = [];
    for (let index = 0; index < count; index += 1) {
      const booking = await completedBooking(await insertUser('summary-customer'), providerId);
      reviewIds.push(await insertReviewAt(booking, new Date()));
    }
    return { providerId, reviewIds };
  }

  test('counts every status separately and uses completed analyses as the denominator', async () => {
    const { providerId, reviewIds } = await providerWithReviews(8);
    await insertAnalysis(reviewIds[0], { status: 'completed', sentiment: 'positive', fakeRiskScore: 0.1 });
    await insertAnalysis(reviewIds[1], { status: 'completed', sentiment: 'negative', fakeRiskScore: 0.9 });
    await insertAnalysis(reviewIds[2], { status: 'pending' });
    await insertAnalysis(reviewIds[3], { status: 'processing' });
    await insertAnalysis(reviewIds[4], { status: 'failed' });
    await insertAnalysis(reviewIds[5], { status: 'skipped' });

    const summary = await service.getProviderAnalysisSummary(providerId);

    expect(summary).toEqual({
      providerId,
      totalReviewCount: 8,
      completedCount: 2,
      pendingCount: 1,
      processingCount: 1,
      failedCount: 1,
      skippedCount: 1,
      notQueuedCount: 2,
      analysisCoverage: 0.25,
      sentimentCounts: { positive: 1, negative: 1, neutral: 0, mixed: 0 },
      sentimentRatios: { positive: 0.5, negative: 0.5, neutral: 0, mixed: 0 },
      suspiciousCount: 1,
      suspiciousRatio: 0.5,
      averageFakeRiskScore: 0.5,
      ratioDenominator: 'completedCount',
      versions: [
        {
          contractVersion: '1.0',
          modelVersion: 'mock-review-analysis',
          riskPolicyVersion: 'example-policy-1',
          riskThreshold: 0.7,
          completedCount: 2,
        },
      ],
    });
  });

  test('returns null ratios when no analysis has completed', async () => {
    const { providerId, reviewIds } = await providerWithReviews(2);
    await insertAnalysis(reviewIds[0], { status: 'failed' });

    const summary = await service.getProviderAnalysisSummary(providerId);

    expect(summary).toMatchObject({
      totalReviewCount: 2,
      completedCount: 0,
      failedCount: 1,
      notQueuedCount: 1,
      analysisCoverage: 0,
      suspiciousRatio: null,
      averageFakeRiskScore: null,
      sentimentRatios: { positive: null, negative: null, neutral: null, mixed: null },
      versions: [],
    });
  });

  test('handles a provider with no reviews', async () => {
    const { providerId } = await providerWithReviews(0);
    await expect(service.getProviderAnalysisSummary(providerId)).resolves.toMatchObject({
      totalReviewCount: 0,
      notQueuedCount: 0,
      analysisCoverage: null,
      suspiciousRatio: null,
    });
  });
});

describe('admin endpoints', () => {
  test('return a single analysis, a not-queued review and a provider summary', async () => {
    const review = await newReviewWithTask('Synthetic review for the endpoint.');
    await worker(async (payload) => analysisFor(payload)).runOnce();
    const unqueued = await newReviewWithTask(null);
    await db.query(`DELETE FROM ${ANALYSES} WHERE review_id = $1`, [unqueued.id]);

    const single = await request(app).get(`/api/v1/review-analyses/reviews/${review.id}`).set(bearer(['admin']));
    expect(single.status).toBe(200);
    expect(single.body.analysis).toMatchObject({ reviewId: review.id, status: 'completed', fakeRiskScore: 0.1 });
    expect(single.body.analysis).not.toHaveProperty('inputPayload');

    const notQueued = await request(app).get(`/api/v1/review-analyses/reviews/${unqueued.id}`).set(bearer(['admin']));
    expect(notQueued.body.analysis).toEqual({ reviewId: unqueued.id, status: 'not_queued' });

    const summary = await request(app)
      .get(`/api/v1/review-analyses/providers/${review.providerId}/summary`)
      .set(bearer(['admin']));
    expect(summary.status).toBe(200);
    expect(summary.body.summary).toMatchObject({ totalReviewCount: 1, completedCount: 1 });
  });

  test('return 404 for an unknown review and 403 for a customer', async () => {
    const unknown = await request(app)
      .get('/api/v1/review-analyses/reviews/0f9e8d7c-6b5a-4c3d-9e2f-1a0b9c8d7e6f')
      .set(bearer(['admin']));
    expect(unknown.status).toBe(404);

    const customerUserId = await insertUser('endpoint-customer');
    const assignedRole = await db.query(
      `INSERT INTO user_roles (user_id, role_id)
       SELECT $1, id FROM roles WHERE code = 'customer'
       RETURNING role_id`,
      [customerUserId],
    );
    expect(assignedRole.rowCount).toBe(1);

    const customer = await request(app)
      .get('/api/v1/review-analyses/reviews/0f9e8d7c-6b5a-4c3d-9e2f-1a0b9c8d7e6f')
      .set(bearer(['customer'], customerUserId));
    expect(customer.status).toBe(403);
    expect(customer.body.error.code).toBe('FORBIDDEN');
  });
});

// Runs last, after every other test has written to the temporary schema.
test('leaves any pre-existing public review_analyses table unchanged', async () => {
  await expect(publicTableSnapshot()).resolves.toEqual(publicTableBefore);
});
