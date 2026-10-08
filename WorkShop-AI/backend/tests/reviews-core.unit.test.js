/**
 * Week 9 - Reviews & Ratings Core (unit tests)
 *
 * Covers the rules of the review module without needing Postgres:
 *  - createReview: only completed bookings, only the booking customer, only once
 *  - getBookingReview: customer / provider / admin may read, others 403, 404 cases
 *  - getProviderRatingSummary: 404 for unknown provider, aggregate mapping,
 *    rounding, and null averages when a provider has no reviews
 *
 * Repositories are replaced with jest mocks, so these run in milliseconds.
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

const { getPool } = require('../src/config/database');
const workflowRepository = require('../src/repositories/workflow.repository');
const providerRepository = require('../src/repositories/provider.repository');
const supportRepository = require('../src/repositories/support.repository');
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

beforeEach(() => {
  query = jest.fn();
  getPool.mockReturnValue({ query });
});

describe('createReview (existing rules)', () => {
  test('404 when the booking does not exist', async () => {
    workflowRepository.findBookingById.mockResolvedValue(null);
    await expect(supportService.createReview(BOOKING_ID, CUSTOMER_USER_ID, reviewInput))
      .rejects.toMatchObject({ code: 'BOOKING_NOT_FOUND' });
    expect(query).not.toHaveBeenCalled();
  });

  test('403 when someone other than the booking customer reviews', async () => {
    workflowRepository.findBookingById.mockResolvedValue(completedBooking);
    await expect(supportService.createReview(BOOKING_ID, STRANGER_USER_ID, reviewInput))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(query).not.toHaveBeenCalled();
  });

  test.each(['pending', 'confirmed', 'in_progress', 'cancelled'])(
    '409 when the booking is %s instead of completed',
    async (status) => {
      workflowRepository.findBookingById.mockResolvedValue({ ...completedBooking, status });
      await expect(supportService.createReview(BOOKING_ID, CUSTOMER_USER_ID, reviewInput))
        .rejects.toMatchObject({ code: 'BOOKING_NOT_COMPLETED' });
      expect(query).not.toHaveBeenCalled();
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
