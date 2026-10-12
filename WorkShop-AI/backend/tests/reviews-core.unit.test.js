/**
 * Week 9 - Reviews & Ratings Core (unit tests)
 *
 * Covers the rules of the review module without needing Postgres:
 *  - createReview: only completed bookings, only the booking customer, only once,
 *    and the review + its AI analysis task are written in one transaction
 *  - getBookingReview: customer / provider / admin may read, others 403, 404 cases
 *  - getProviderRatingSummary: 404 for unknown provider, aggregate mapping,
 *    rounding, and null averages when a provider has no reviews
 *  - listProviderReviews: public shape (no customerId / bookingId) and a total
 *    that survives a page past the end
 *
 * Repositories are replaced with jest mocks, so these run in milliseconds.
 * withTransaction is mocked to run its callback with a fake client whose query
 * is the same jest mock, so SQL sent inside the transaction can be asserted.
 */

jest.mock('../src/config/database', () => ({
  getPool: jest.fn(),
  withTransaction: jest.fn(),
}));
jest.mock('../src/repositories/workflow.repository', () => ({
  findBookingById: jest.fn(),
}));
jest.mock('../src/repositories/provider.repository', () => ({
  findProviderById: jest.fn(),
  findProviderByUserId: jest.fn(),
}));
jest.mock('../src/services/interaction.service', () => ({
  recordInteraction: jest.fn(),
}));
jest.mock('../src/realtime/publisher', () => ({
  publishMessageCreated: jest.fn(),
}));
jest.mock('../src/services/notification.service', () => ({
  notifyUsers: jest.fn(),
  NOTIFICATION_TYPES: {},
}));
// The analysis module has its own unit and integration tests; here we only
// check that createReview hands it the new review id and the same client.
jest.mock('../src/services/review-analysis.service', () => ({
  enqueueReviewAnalysis: jest.fn(),
}));

const { getPool, withTransaction } = require('../src/config/database');
const workflowRepository = require('../src/repositories/workflow.repository');
const providerRepository = require('../src/repositories/provider.repository');
const supportRepository = require('../src/repositories/support.repository');
const { recordInteraction } = require('../src/services/interaction.service');
const { enqueueReviewAnalysis } = require('../src/services/review-analysis.service');
const supportService = require('../src/services/support.service');

const BOOKING_ID = '11111111-1111-4111-8111-111111111111';
const CUSTOMER_USER_ID = '22222222-2222-4222-8222-222222222222';
const PROVIDER_USER_ID = '33333333-3333-4333-8333-333333333333';
const PROVIDER_ID = '44444444-4444-4444-8444-444444444444';
const STRANGER_USER_ID = '55555555-5555-4555-8555-555555555555';

const completedBooking = {
  id: BOOKING_ID,
  customerId: CUSTOMER_USER_ID,
  providerId: PROVIDER_ID,
  serviceId: null,
  serviceRequestId: null,
  status: 'completed',
};

const reviewInput = {
  overallRating: 5,
  serviceQualityRating: 5,
  communicationRating: 4,
  priceSatisfactionRating: 4,
  punctualityRating: 5,
  reviewText: 'Çok iyi iş çıkardı, tavsiye ederim.',
};

const reviewRow = {
  id: '66666666-6666-4666-8666-666666666666',
  booking_id: BOOKING_ID,
  customer_id: CUSTOMER_USER_ID,
  provider_id: PROVIDER_ID,
  overall_rating: 5,
  service_quality_rating: 5,
  communication_rating: 4,
  price_satisfaction_rating: 4,
  punctuality_rating: 5,
  review_text: reviewInput.reviewText,
  created_at: '2026-10-07T00:00:00.000Z',
  updated_at: '2026-10-07T00:00:00.000Z',
};

let query;
let client;

beforeEach(() => {
  jest.clearAllMocks();
  query = jest.fn();
  client = { query };
  getPool.mockReturnValue({ query });
  withTransaction.mockImplementation(async (work) => work(client));
  enqueueReviewAnalysis.mockResolvedValue({ outcome: 'created', analysis: null });
});

describe('createReview (existing rules)', () => {
  test('404 when the booking does not exist', async () => {
    workflowRepository.findBookingById.mockResolvedValue(null);
    await expect(supportService.createReview(BOOKING_ID, CUSTOMER_USER_ID, reviewInput))
      .rejects.toMatchObject({ code: 'BOOKING_NOT_FOUND' });
    expect(query).not.toHaveBeenCalled();
    expect(enqueueReviewAnalysis).not.toHaveBeenCalled();
  });

  test('403 when someone other than the booking customer reviews', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    await expect(supportService.createReview(BOOKING_ID, STRANGER_USER_ID, reviewInput))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(query).not.toHaveBeenCalled();
    expect(enqueueReviewAnalysis).not.toHaveBeenCalled();
  });

  test.each(['pending', 'confirmed', 'in_progress', 'cancelled'])(
    '409 when the booking is %s instead of completed',
    async (status) => {
      workflowRepository.findBookingById.mockResolvedValue({ ...completedBooking, status });
      await expect(supportService.createReview(BOOKING_ID, CUSTOMER_USER_ID, reviewInput))
        .rejects.toMatchObject({ code: 'BOOKING_NOT_COMPLETED' });
      expect(query).not.toHaveBeenCalled();
      expect(enqueueReviewAnalysis).not.toHaveBeenCalled();
    },
  );

  test('creates the review for the customer of a completed booking', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    query.mockResolvedValue({ rows: [reviewRow] });

    const review = await supportService.createReview(BOOKING_ID, CUSTOMER_USER_ID, reviewInput);

    expect(review).toMatchObject({
      bookingId: BOOKING_ID,
      customerId: CUSTOMER_USER_ID,
      providerId: PROVIDER_ID,
      overallRating: 5,
      communicationRating: 4,
      reviewText: reviewInput.reviewText,
    });
    // customer and provider come from the booking, never from the request body
    const [, values] = query.mock.calls[0];
    expect(values.slice(0, 3)).toEqual([BOOKING_ID, CUSTOMER_USER_ID, PROVIDER_ID]);
  });

  test('409 REVIEW_EXISTS on the second review of the same booking', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    query.mockRejectedValue(Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint: 'reviews_booking_unique',
    }));
    await expect(supportService.createReview(BOOKING_ID, CUSTOMER_USER_ID, reviewInput))
      .rejects.toMatchObject({ code: 'REVIEW_EXISTS' });
    expect(enqueueReviewAnalysis).not.toHaveBeenCalled();
    expect(recordInteraction).not.toHaveBeenCalled();
  });
});

describe('createReview -> AI review analysis queue', () => {
  test('inserts the review and enqueues its analysis in the same transaction', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    query.mockResolvedValue({ rows: [reviewRow] });

    await supportService.createReview(BOOKING_ID, CUSTOMER_USER_ID, reviewInput);

    expect(withTransaction).toHaveBeenCalledTimes(1);
    // the review INSERT ran on the transaction client, not on the pool
    expect(getPool).not.toHaveBeenCalled();
    expect(query.mock.calls[0][0]).toMatch(/INSERT INTO reviews/);
    // the task is enqueued once, for the stored review id, with the same client
    expect(enqueueReviewAnalysis).toHaveBeenCalledTimes(1);
    expect(enqueueReviewAnalysis).toHaveBeenCalledWith(reviewRow.id, client);
  });

  test('a rating-only review is still handed to the queue (it marks it skipped)', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    query.mockResolvedValue({ rows: [{ ...reviewRow, review_text: null }] });

    const { reviewText, ...ratingOnly } = reviewInput;
    const review = await supportService.createReview(BOOKING_ID, CUSTOMER_USER_ID, ratingOnly);

    expect(review.reviewText).toBeNull();
    expect(enqueueReviewAnalysis).toHaveBeenCalledWith(reviewRow.id, client);
  });

  test('records the interaction only after the transaction succeeded', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    query.mockResolvedValue({ rows: [reviewRow] });

    await supportService.createReview(BOOKING_ID, CUSTOMER_USER_ID, reviewInput);

    expect(recordInteraction).toHaveBeenCalledTimes(1);
    expect(recordInteraction).toHaveBeenCalledWith(expect.objectContaining({
      userId: CUSTOMER_USER_ID,
      type: 'review',
      providerId: PROVIDER_ID,
    }));
    const enqueueOrder = enqueueReviewAnalysis.mock.invocationCallOrder[0];
    const interactionOrder = recordInteraction.mock.invocationCallOrder[0];
    expect(enqueueOrder).toBeLessThan(interactionOrder);
  });

  test('if enqueueing fails the error propagates and no interaction is recorded', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    query.mockResolvedValue({ rows: [reviewRow] });
    const failure = Object.assign(new Error('task insert failed'), { code: 'XX000' });
    enqueueReviewAnalysis.mockRejectedValue(failure);

    await expect(supportService.createReview(BOOKING_ID, CUSTOMER_USER_ID, reviewInput))
      .rejects.toBe(failure);
    expect(recordInteraction).not.toHaveBeenCalled();
  });

  test('works the same when analysis is disabled (enqueue returns disabled)', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    query.mockResolvedValue({ rows: [reviewRow] });
    enqueueReviewAnalysis.mockResolvedValue({ outcome: 'disabled', analysis: null });

    const review = await supportService.createReview(BOOKING_ID, CUSTOMER_USER_ID, reviewInput);

    expect(review.id).toBe(reviewRow.id);
    expect(recordInteraction).toHaveBeenCalledTimes(1);
  });
});

describe('getBookingReview (GET /bookings/:bookingId/reviews)', () => {
  test('404 BOOKING_NOT_FOUND when the booking does not exist', async () => {
    workflowRepository.findBookingById.mockResolvedValue(null);
    await expect(supportService.getBookingReview(BOOKING_ID, CUSTOMER_USER_ID, ['customer']))
      .rejects.toMatchObject({ code: 'BOOKING_NOT_FOUND' });
  });

  test('the booking customer can read the review', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    query.mockResolvedValue({ rows: [reviewRow] });

    const review = await supportService.getBookingReview(BOOKING_ID, CUSTOMER_USER_ID, ['customer']);

    expect(review).toMatchObject({ id: reviewRow.id, bookingId: BOOKING_ID });
    expect(providerRepository.findProviderByUserId).not.toHaveBeenCalled();
  });

  test('the booking provider can read the review', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    providerRepository.findProviderByUserId.mockResolvedValue({ id: PROVIDER_ID, userId: PROVIDER_USER_ID });
    query.mockResolvedValue({ rows: [reviewRow] });

    const review = await supportService.getBookingReview(BOOKING_ID, PROVIDER_USER_ID, ['provider']);

    expect(review.id).toBe(reviewRow.id);
  });

  test('a different provider gets 403', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    providerRepository.findProviderByUserId.mockResolvedValue({
      id: '77777777-7777-4777-8777-777777777777',
      userId: STRANGER_USER_ID,
    });
    await expect(supportService.getBookingReview(BOOKING_ID, STRANGER_USER_ID, ['provider']))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(query).not.toHaveBeenCalled();
  });

  test('an unrelated customer gets 403', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    await expect(supportService.getBookingReview(BOOKING_ID, STRANGER_USER_ID, ['customer']))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(query).not.toHaveBeenCalled();
  });

  test('an admin can read any review', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    query.mockResolvedValue({ rows: [reviewRow] });
    const review = await supportService.getBookingReview(BOOKING_ID, STRANGER_USER_ID, ['admin']);
    expect(review.id).toBe(reviewRow.id);
  });

  test('404 REVIEW_NOT_FOUND when the booking has not been reviewed yet', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    query.mockResolvedValue({ rows: [] });
    await expect(supportService.getBookingReview(BOOKING_ID, CUSTOMER_USER_ID, ['customer']))
      .rejects.toMatchObject({ code: 'REVIEW_NOT_FOUND' });
  });
});

describe('listProviderReviews (GET /providers/:providerId/reviews)', () => {
  // The count query and the page query run separately; answer each by its SQL.
  function answerQueries({ total, rows }) {
    query.mockImplementation(async (sql) => (
      /COUNT\(\*\)/.test(sql)
        ? { rows: [{ total_count: total }] }
        : { rows }
    ));
  }

  test('404 PROVIDER_NOT_FOUND for an unknown provider', async () => {
    providerRepository.findProviderById.mockResolvedValue(null);
    await expect(supportService.listProviderReviews(PROVIDER_ID, { page: 1, limit: 5 }))
      .rejects.toMatchObject({ code: 'PROVIDER_NOT_FOUND' });
    expect(query).not.toHaveBeenCalled();
  });

  test('the public list does not expose customerId or bookingId', async () => {
    providerRepository.findProviderById.mockResolvedValue({ id: PROVIDER_ID });
    answerQueries({ total: 1, rows: [reviewRow] });

    const result = await supportService.listProviderReviews(PROVIDER_ID, { page: 1, limit: 5 });

    expect(result.reviews).toHaveLength(1);
    expect(result.reviews[0]).toMatchObject({ id: reviewRow.id, overallRating: 5 });
    expect(result.reviews[0]).not.toHaveProperty('customerId');
    expect(result.reviews[0]).not.toHaveProperty('bookingId');
  });

  test('keeps the real total when the page is past the end', async () => {
    providerRepository.findProviderById.mockResolvedValue({ id: PROVIDER_ID });
    answerQueries({ total: 6, rows: [] });

    const result = await supportService.listProviderReviews(PROVIDER_ID, { page: 9, limit: 5 });

    expect(result.reviews).toEqual([]);
    expect(result.pagination).toMatchObject({ total: 6 });
  });
});

describe('getProviderRatingSummary (GET /providers/:providerId/rating-summary)', () => {
  test('404 PROVIDER_NOT_FOUND for an unknown provider', async () => {
    providerRepository.findProviderById.mockResolvedValue(null);
    await expect(supportService.getProviderRatingSummary(PROVIDER_ID))
      .rejects.toMatchObject({ code: 'PROVIDER_NOT_FOUND' });
    expect(query).not.toHaveBeenCalled();
  });

  test('maps averages (2 decimals), distribution and count', async () => {
    providerRepository.findProviderById.mockResolvedValue({ id: PROVIDER_ID });
    // Postgres returns AVG() as a numeric string
    query.mockResolvedValue({
      rows: [{
        review_count: 3,
        overall_avg: '4.3333333333333333',
        service_quality_avg: '4.6666666666666667',
        communication_avg: '4.0000000000000000',
        price_satisfaction_avg: '3.6666666666666667',
        punctuality_avg: '5.0000000000000000',
        stars_5: 2,
        stars_4: 0,
        stars_3: 1,
        stars_2: 0,
        stars_1: 0,
        last_reviewed_at: '2026-10-07T00:00:00.000Z',
      }],
    });

    const summary = await supportService.getProviderRatingSummary(PROVIDER_ID);

    expect(summary).toEqual({
      providerId: PROVIDER_ID,
      reviewCount: 3,
      averages: {
        overall: 4.33,
        serviceQuality: 4.67,
        communication: 4,
        priceSatisfaction: 3.67,
        punctuality: 5,
      },
      distribution: { 5: 2, 4: 0, 3: 1, 2: 0, 1: 0 },
      lastReviewedAt: '2026-10-07T00:00:00.000Z',
    });
    const [sql, values] = query.mock.calls[0];
    expect(sql).toMatch(/FROM reviews/);
    expect(values).toEqual([PROVIDER_ID]);
  });

  test('a provider with no reviews gets count 0 and null averages (not 0)', async () => {
    providerRepository.findProviderById.mockResolvedValue({ id: PROVIDER_ID });
    query.mockResolvedValue({
      rows: [{
        review_count: 0,
        overall_avg: null,
        service_quality_avg: null,
        communication_avg: null,
        price_satisfaction_avg: null,
        punctuality_avg: null,
        stars_5: 0,
        stars_4: 0,
        stars_3: 0,
        stars_2: 0,
        stars_1: 0,
        last_reviewed_at: null,
      }],
    });

    const summary = await supportService.getProviderRatingSummary(PROVIDER_ID);

    expect(summary.reviewCount).toBe(0);
    expect(Object.values(summary.averages)).toEqual([null, null, null, null, null]);
    expect(summary.lastReviewedAt).toBeNull();
  });
});

describe('repository export surface', () => {
  test('new repository functions are exported', () => {
    expect(typeof supportRepository.findReviewByBookingId).toBe('function');
    expect(typeof supportRepository.getProviderRatingSummary).toBe('function');
  });
});