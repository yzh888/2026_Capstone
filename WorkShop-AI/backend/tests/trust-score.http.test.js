jest.mock('../src/services/trust-score.service', () => ({
  getProviderTrustScore: jest.fn(),
}));

process.env.NODE_ENV = 'test';

const request = require('supertest');
const { app } = require('../src/app');
const trustScoreService = require('../src/services/trust-score.service');
const { AppError } = require('../src/utils/app-error');

const PROVIDER_ID =
  '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  trustScoreService.getProviderTrustScore.mockReset();
});

describe('GET /api/v1/providers/:id/trust-score', () => {
  test('returns only public fields without requiring a login', async () => {
    trustScoreService.getProviderTrustScore.mockResolvedValue({
      providerId: PROVIDER_ID,
      score: 85,
      status: 'provisional',
      version: 'trust-score-v1',
      components: {
        suspiciousReviewPenalty: 6,
      },
      evidence: {
        suspiciousReviewRatio: 0.2,
      },
    });

    const response = await request(app)
      .get(`/api/v1/providers/${PROVIDER_ID}/trust-score`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      trustScore: {
        providerId: PROVIDER_ID,
        score: 85,
        status: 'provisional',
        version: 'trust-score-v1',
      },
    });
    expect(
      trustScoreService.getProviderTrustScore,
    ).toHaveBeenCalledWith(PROVIDER_ID);
  });

  test('rejects an invalid provider ID before calling the service', async () => {
    const response = await request(app)
      .get('/api/v1/providers/not-a-uuid/trust-score');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(
      trustScoreService.getProviderTrustScore,
    ).not.toHaveBeenCalled();
  });

  test('returns 404 when the provider does not exist', async () => {
    trustScoreService.getProviderTrustScore.mockRejectedValue(
      new AppError(
        404,
        'PROVIDER_NOT_FOUND',
        'Provider profile was not found.',
      ),
    );

    const response = await request(app)
      .get(`/api/v1/providers/${PROVIDER_ID}/trust-score`);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('PROVIDER_NOT_FOUND');
  });

  test('returns 404 when the provider trust score is not publicly available', async () => {
    trustScoreService.getProviderTrustScore.mockRejectedValue(
      new AppError(
        404,
        'PROVIDER_NOT_AVAILABLE',
        'Provider trust score is not publicly available.',
      ),
    );

    const response = await request(app)
      .get(`/api/v1/providers/${PROVIDER_ID}/trust-score`);

    expect(response.status).toBe(404);

    expect(response.body.error).toMatchObject({
      code: 'PROVIDER_NOT_AVAILABLE',
      message: 'Provider trust score is not publicly available.',
    });

    expect(
      trustScoreService.getProviderTrustScore,
    ).toHaveBeenCalledWith(PROVIDER_ID);
  });
});