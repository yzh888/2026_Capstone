const {
  dropTestSchema,
  installTestSchema,
  testSchema,
} = require('./helpers/test-schema');

const previousReviewAnalysisEnabled =
  process.env.REVIEW_ANALYSIS_ENABLED;
process.env.REVIEW_ANALYSIS_ENABLED = 'false';

const request = require('supertest');
const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');
const trustScoreRepository = require('../src/repositories/trust-score.repository');
const trustScoreService = require('../src/services/trust-score.service');

jest.setTimeout(60_000);

let db;
let providerId;
let reviewId;

async function insertUser(email) {
  const result = await db.query(
    `INSERT INTO users (email, display_name)
     VALUES ($1, $2)
     RETURNING id`,
    [email, email],
  );
  return result.rows[0].id;
}

beforeAll(async () => {
  await installTestSchema();

  db = new Client(getDatabaseConfig());
  await db.connect();

  for (const connection of [db, getPool()]) {
    const result = await connection.query(
      'SELECT current_schema() AS schema_name',
    );
    if (result.rows[0].schema_name !== testSchema) {
      throw new Error(
        'Trust Score test is not using the temporary database schema.',
      );
    }
  }

  const providerUserId = await insertUser(
    'trust-provider@integration.test',
  );
  const customerId = await insertUser(
    'trust-customer@integration.test',
  );

  const provider = await db.query(
    `INSERT INTO providers
       (user_id, business_name, verification_status)
     VALUES ($1, 'Trust Score Test Provider', 'verified')
     RETURNING id`,
    [providerUserId],
  );
  providerId = provider.rows[0].id;

  await db.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE code = 'provider'`,
    [providerUserId],
  );

  const location = await db.query(
    `INSERT INTO locations (country_code, city)
     VALUES ('AU', 'Sydney')
     RETURNING id`,
  );

  const serviceRequest = await db.query(
    `INSERT INTO service_requests
       (customer_id, location_id, raw_query, currency)
     VALUES ($1, $2, 'Test repair request', 'AUD')
     RETURNING id`,
    [customerId, location.rows[0].id],
  );

  const quote = await db.query(
    `INSERT INTO quotes
       (service_request_id, provider_id, amount_minor, currency, status)
     VALUES ($1, $2, 10000, 'AUD', 'accepted')
     RETURNING id`,
    [serviceRequest.rows[0].id, providerId],
  );

  const booking = await db.query(
    `INSERT INTO bookings
       (customer_id, provider_id, service_request_id, quote_id,
        location_id, starts_at, ends_at, agreed_price_minor,
        currency, status)
     VALUES
       ($1, $2, $3, $4, $5,
        NOW() - INTERVAL '3 hours',
        NOW() - INTERVAL '2 hours',
        10000, 'AUD', 'completed')
     RETURNING id`,
    [
      customerId,
      providerId,
      serviceRequest.rows[0].id,
      quote.rows[0].id,
      location.rows[0].id,
    ],
  );

  const review = await db.query(
    `INSERT INTO reviews
       (booking_id, customer_id, provider_id, overall_rating,
        review_text, service_quality_rating, communication_rating,
        price_satisfaction_rating, punctuality_rating)
     VALUES
       ($1, $2, $3, 5, 'Reliable service.',
        5, 5, 5, 5)
     RETURNING id`,
    [booking.rows[0].id, customerId, providerId],
  );
  reviewId = review.rows[0].id;
});

beforeEach(async () => {
  process.env.REVIEW_ANALYSIS_ENABLED = 'false';
  await db.query(
    `DELETE FROM "${testSchema}".review_analyses`,
  );
});

afterAll(async () => {
  if (db) {
    await db.end();
  }
  await closePool();
  await dropTestSchema();

  if (previousReviewAnalysisEnabled === undefined) {
    delete process.env.REVIEW_ANALYSIS_ENABLED;
  } else {
    process.env.REVIEW_ANALYSIS_ENABLED =
      previousReviewAnalysisEnabled;
  }
});

describe('Provider Trust Score with PostgreSQL', () => {
  test('uses real rating and booking data with provisional AI fallback', async () => {
    const inputs =
      await trustScoreRepository.getProviderTrustScoreInputs(
        providerId,
      );

    expect(inputs).toEqual({
      providerId,
      averageRating: 5,
      reviewCount: 1,
      analyzableReviewCount: 1,
      verificationStatus: 'verified',
      completedBookingCount: 1,
    });

    const response = await request(app)
      .get(`/api/v1/providers/${providerId}/trust-score`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      trustScore: {
        providerId,
        score: 25,
        status: 'provisional',
        version: 'trust-score-v1',
      },
    });
  });

  test('uses the real analysis summary while minimum counts remain provisional', async () => {
    await db.query(
      `INSERT INTO "${testSchema}".review_analyses
         (review_id, status, contract_version, input_payload,
          sentiment, sentiment_score, fake_risk_score,
          is_suspicious, model_version, risk_threshold,
          risk_policy_version, analyzed_at)
       VALUES
         ($1, 'completed', '1.0', '{}'::jsonb,
          'positive', 0.9, 0.1,
          false, 'integration-test-fixture', 0.7,
          'integration-test-policy-v1', NOW())`,
      [reviewId],
    );
    process.env.REVIEW_ANALYSIS_ENABLED = 'true';

    const internalResult =
      await trustScoreService.getProviderTrustScore(providerId);

    expect(internalResult.status).toBe('provisional');
    expect(internalResult.score).toBe(26);
    expect(internalResult.evidence.analyzableReviewCount).toBe(1);
    expect(internalResult.evidence.analyzedReviewCount).toBe(1);
    expect(internalResult.evidence.analysisCoverage).toBe(1);
    expect(internalResult.evidence.positiveSentimentRatio).toBe(1);
    expect(internalResult.evidence.suspiciousReviewRatio).toBe(0);

    const response = await request(app)
      .get(`/api/v1/providers/${providerId}/trust-score`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      trustScore: {
        providerId,
        score: 26,
        status: 'provisional',
        version: 'trust-score-v1',
      },
    });
  });

  test('excludes a rating-only review from real analysis coverage', async () => {
    const providerUserId = await insertUser(
      'partial-provider@integration.test',
    );
    const customerId = await insertUser(
      'partial-customer@integration.test',
    );

    const provider = await db.query(
      `INSERT INTO providers
         (user_id, business_name, verification_status)
       VALUES ($1, 'Partial Analysis Provider', 'verified')
       RETURNING id`,
      [providerUserId],
    );
    const partialProviderId = provider.rows[0].id;

    await db.query(
      `INSERT INTO user_roles (user_id, role_id)
       SELECT $1, id FROM roles WHERE code = 'provider'`,
      [providerUserId],
    );

    const location = await db.query(
      `INSERT INTO locations (country_code, city)
       VALUES ('AU', 'Sydney')
       RETURNING id`,
    );

    const reviewIds = [];

    for (let index = 0; index < 2; index += 1) {
      const serviceRequest = await db.query(
        `INSERT INTO service_requests
           (customer_id, location_id, raw_query, currency)
         VALUES ($1, $2, 'Partial analysis test request', 'AUD')
         RETURNING id`,
        [customerId, location.rows[0].id],
      );

      const quote = await db.query(
        `INSERT INTO quotes
           (service_request_id, provider_id, amount_minor, currency, status)
         VALUES ($1, $2, 10000, 'AUD', 'accepted')
         RETURNING id`,
        [serviceRequest.rows[0].id, partialProviderId],
      );

      const booking = await db.query(
        `INSERT INTO bookings
           (customer_id, provider_id, service_request_id, quote_id,
            location_id, starts_at, ends_at, agreed_price_minor,
            currency, status)
         VALUES
           ($1, $2, $3, $4, $5,
            NOW() - INTERVAL '3 hours' - ($6::int * INTERVAL '1 day'),
            NOW() - INTERVAL '2 hours' - ($6::int * INTERVAL '1 day'),
            10000, 'AUD', 'completed')
         RETURNING id`,
        [
          customerId,
          partialProviderId,
          serviceRequest.rows[0].id,
          quote.rows[0].id,
          location.rows[0].id,
          index,
        ],
      );

      const reviewText =
        index === 0
          ? 'Partial coverage test review.'
          : null;

      const review = await db.query(
        `INSERT INTO reviews
           (booking_id, customer_id, provider_id, overall_rating,
            review_text, service_quality_rating, communication_rating,
            price_satisfaction_rating, punctuality_rating)
         VALUES
           ($1, $2, $3, 5, $4,
            5, 5, 5, 5)
         RETURNING id`,
        [
          booking.rows[0].id,
          customerId,
          partialProviderId,
          reviewText,
        ],
      );
      reviewIds.push(review.rows[0].id);
    }

    const withoutAnalysis =
      await trustScoreService.getProviderTrustScore(
        partialProviderId,
      );

    expect(withoutAnalysis.evidence).toMatchObject({
      reviewCount: 2,
      analyzableReviewCount: 1,
      analyzedReviewCount: 0,
      skippedNoReviewTextCount: 0,
      analysisCoverage: 0,
    });

    await db.query(
      `INSERT INTO "${testSchema}".review_analyses
         (review_id, status, contract_version, input_payload,
          sentiment, sentiment_score, fake_risk_score,
          is_suspicious, model_version, risk_threshold,
          risk_policy_version, analyzed_at)
       VALUES
         ($1, 'completed', '1.0', '{}'::jsonb,
          'positive', 0.9, 0.9,
          true, 'integration-test-fixture', 0.7,
          'integration-test-policy-v1', NOW())`,
      [reviewIds[0]],
    );
    process.env.REVIEW_ANALYSIS_ENABLED = 'true';

    const analyzedResult =
      await trustScoreService.getProviderTrustScore(
        partialProviderId,
      );

    expect(analyzedResult.status).toBe('provisional');
    expect(analyzedResult.evidence).toMatchObject({
      reviewCount: 2,
      analyzableReviewCount: 1,
      completedBookingCount: 2,
      analyzedReviewCount: 1,
      skippedNoReviewTextCount: 0,
      analysisCoverage: 1,
      positiveSentimentRatio: 1,
      suspiciousReviewRatio: 1,
    });

    expect(
      analyzedResult.components.suspiciousReviewPenalty,
    ).toBe(30);

    expect(analyzedResult.score).toBeLessThan(
      withoutAnalysis.score,
    );

    const response = await request(app)
      .get(`/api/v1/providers/${partialProviderId}/trust-score`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      trustScore: {
        providerId: partialProviderId,
        score: analyzedResult.score,
        status: 'provisional',
        version: 'trust-score-v1',
      },
    });
  });

  test.each([
    'rejected',
    'suspended',
  ])(
    'does not expose a public score for a %s provider',
    async (verificationStatus) => {
      try {
        await db.query(
          `UPDATE providers
           SET verification_status = $1
           WHERE id = $2`,
          [verificationStatus, providerId],
        );

        const response = await request(app)
          .get(`/api/v1/providers/${providerId}/trust-score`);

        expect(response.status).toBe(404);

        expect(response.body.error).toMatchObject({
          code: 'PROVIDER_NOT_AVAILABLE',
          message: 'Provider trust score is not publicly available.',
        });

        expect(response.body).not.toHaveProperty('trustScore');
      } finally {
        await db.query(
          `UPDATE providers
           SET verification_status = 'verified'
           WHERE id = $1`,
          [providerId],
        );
      }
    },
  );

  test('operational suspension hides the public score and restoration exposes it again', async () => {
    const url = `/api/v1/providers/${providerId}/trust-score`;

    const before = await request(app).get(url);
    expect(before.status).toBe(200);

    await db.query(
      `UPDATE providers SET operational_status = 'suspended' WHERE id = $1`,
      [providerId],
    );

    try {
      const whileSuspended = await request(app).get(url);
      expect(whileSuspended.status).toBe(404);
      expect(whileSuspended.body.error.code).toBe('PROVIDER_NOT_AVAILABLE');
      expect(whileSuspended.body).not.toHaveProperty('trustScore');

      const stored = await db.query(
        `SELECT verification_status, operational_status
         FROM providers WHERE id = $1`,
        [providerId],
      );
      expect(stored.rows[0]).toMatchObject({
        verification_status: 'verified',
        operational_status: 'suspended',
      });

      const historicalInputs =
        await trustScoreRepository.getProviderTrustScoreInputs(providerId);
      expect(historicalInputs).toMatchObject({
        providerId,
        reviewCount: 1,
        completedBookingCount: 1,
      });
    } finally {
      await db.query(
        `UPDATE providers SET operational_status = 'active' WHERE id = $1`,
        [providerId],
      );
    }

    const afterRestoration = await request(app).get(url);
    expect(afterRestoration.status).toBe(200);
  });
});