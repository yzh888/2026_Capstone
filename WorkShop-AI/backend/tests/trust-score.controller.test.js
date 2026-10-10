jest.mock(
  '../src/services/trust-score.service',
  () => ({
    getProviderTrustScore: jest.fn(),
  }),
);

const trustScoreService = require(
  '../src/services/trust-score.service',
);
const trustScoreController = require(
  '../src/controllers/trust-score.controller',
);

const PROVIDER_ID =
  '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  jest.resetAllMocks();
});

describe('trust-score controller', () => {
  test('returns only public trust score fields', async () => {
    const internalResult = {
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
      provisionalCapApplied: true,
    };

    trustScoreService.getProviderTrustScore
      .mockResolvedValue(internalResult);

    const request = {
      validated: {
        params: { id: PROVIDER_ID },
      },
    };
    const response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    await trustScoreController.getProviderTrustScore(
      request,
      response,
    );

    expect(
      trustScoreService.getProviderTrustScore,
    ).toHaveBeenCalledWith(PROVIDER_ID);
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({
      trustScore: {
        providerId: PROVIDER_ID,
        score: 85,
        status: 'provisional',
        version: 'trust-score-v1',
      },
    });
  });

  test('passes service errors to the route error handler', async () => {
    const error = new Error(
      'Provider profile was not found.',
    );

    trustScoreService.getProviderTrustScore
      .mockRejectedValue(error);

    const request = {
      validated: {
        params: { id: PROVIDER_ID },
      },
    };
    const response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    await expect(
      trustScoreController.getProviderTrustScore(
        request,
        response,
      ),
    ).rejects.toBe(error);

    expect(response.status).not.toHaveBeenCalled();
    expect(response.json).not.toHaveBeenCalled();
  });
});