jest.mock('../src/config/database', () => ({
  getPool: jest.fn(),
}));

const { getPool } = require('../src/config/database');
const trustScoreRepository = require(
  '../src/repositories/trust-score.repository',
);

const PROVIDER_ID =
  '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('trust-score repository', () => {
  test('counts only completed bookings for the provider', async () => {
    const query = jest.fn().mockResolvedValue({
      rows: [{
        completed_booking_count: '7',
      }],
    });

    getPool.mockReturnValue({ query });

    const count =
      await trustScoreRepository.getCompletedBookingCount(
        PROVIDER_ID,
      );

    expect(count).toBe(7);
    expect(typeof count).toBe('number');
    expect(query).toHaveBeenCalledTimes(1);

    const [sql, parameters] = query.mock.calls[0];

    expect(sql).toMatch(
      /COUNT\(\*\)::INTEGER AS completed_booking_count/,
    );
    expect(sql).toMatch(/FROM bookings/);
    expect(sql).toMatch(/provider_id = \$1/);
    expect(sql).toMatch(/status = 'completed'/);
    expect(parameters).toEqual([PROVIDER_ID]);
  });

  test('returns 0 when the provider has no completed bookings', async () => {
    const query = jest.fn().mockResolvedValue({
      rows: [{
        completed_booking_count: 0,
      }],
    });

    getPool.mockReturnValue({ query });

    const count =
      await trustScoreRepository.getCompletedBookingCount(
        PROVIDER_ID,
      );

    expect(count).toBe(0);
  });

  test('returns 0 defensively when the query has no result row', async () => {
    const query = jest.fn().mockResolvedValue({
      rows: [],
    });

    getPool.mockReturnValue({ query });

    const count =
      await trustScoreRepository.getCompletedBookingCount(
        PROVIDER_ID,
      );

    expect(count).toBe(0);
  });

  test('uses a supplied transaction client instead of the pool', async () => {
    const client = {
      query: jest.fn().mockResolvedValue({
        rows: [{
          completed_booking_count: 4,
        }],
      }),
    };

    const count =
      await trustScoreRepository.getCompletedBookingCount(
        PROVIDER_ID,
        client,
      );

    expect(count).toBe(4);
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(getPool).not.toHaveBeenCalled();

    const [, parameters] = client.query.mock.calls[0];
    expect(parameters).toEqual([PROVIDER_ID]);
  });

  test('loads all non-AI trust score inputs in one query', async () => {
    const query = jest.fn().mockResolvedValue({
      rows: [{
        provider_id: PROVIDER_ID,
        verification_status: 'verified',
        rating_average: '4.75',
        rating_count: 12,
        analyzable_review_count: '9',
        completed_booking_count: 18,
      }],
    });

    getPool.mockReturnValue({ query });

    const inputs =
      await trustScoreRepository
        .getProviderTrustScoreInputs(PROVIDER_ID);

    expect(inputs).toEqual({
      providerId: PROVIDER_ID,
      averageRating: 4.75,
      reviewCount: 12,
      analyzableReviewCount: 9,
      verificationStatus: 'verified',
      completedBookingCount: 18,
    });

    expect(typeof inputs.analyzableReviewCount).toBe(
      'number',
    );
    expect(query).toHaveBeenCalledTimes(1);

    const [sql, parameters] = query.mock.calls[0];

    expect(sql).toMatch(/FROM providers p/);
    expect(sql).toMatch(/p\.rating_average/);
    expect(sql).toMatch(/p\.rating_count/);
    expect(sql).toMatch(/FROM reviews r/);
    expect(sql).toMatch(/r\.provider_id = p\.id/);
    expect(sql).toMatch(
      /r\.review_text IS NOT NULL/,
    );
    expect(sql).toMatch(
      /AS analyzable_review_count/,
    );
    expect(sql).toMatch(/FROM bookings b/);
    expect(sql).toMatch(/b\.provider_id = p\.id/);
    expect(sql).toMatch(/b\.status = 'completed'/);
    expect(parameters).toEqual([PROVIDER_ID]);
  });

  test('maps a provider with no reviews to a null average', async () => {
    const query = jest.fn().mockResolvedValue({
      rows: [{
        provider_id: PROVIDER_ID,
        verification_status: 'unverified',
        rating_average: '0.00',
        rating_count: 0,
        analyzable_review_count: 0,
        completed_booking_count: 0,
      }],
    });

    getPool.mockReturnValue({ query });

    const inputs =
      await trustScoreRepository
        .getProviderTrustScoreInputs(PROVIDER_ID);

    expect(inputs).toEqual({
      providerId: PROVIDER_ID,
      averageRating: null,
      reviewCount: 0,
      analyzableReviewCount: 0,
      verificationStatus: 'unverified',
      completedBookingCount: 0,
    });
  });

  test('returns null when the provider does not exist', async () => {
    const client = {
      query: jest.fn().mockResolvedValue({
        rows: [],
      }),
    };

    const inputs =
      await trustScoreRepository
        .getProviderTrustScoreInputs(
          PROVIDER_ID,
          client,
        );

    expect(inputs).toBeNull();
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(getPool).not.toHaveBeenCalled();
  });
});