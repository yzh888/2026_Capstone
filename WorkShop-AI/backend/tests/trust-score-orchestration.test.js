jest.mock(
  '../src/repositories/trust-score.repository',
  () => ({
    getProviderTrustScoreInputs: jest.fn(),
  }),
);

jest.mock(
  '../src/services/review-analysis.service',
  () => ({
    getProviderAnalysisSummary: jest.fn(),
  }),
);

jest.mock(
  '../src/repositories/provider.repository',
  () => ({
    findPublicProviderById: jest.fn(),
  }),
);

const trustScoreRepository = require(
  '../src/repositories/trust-score.repository',
);

const providerRepository = require(
  '../src/repositories/provider.repository',
);

const reviewAnalysisService = require(
  '../src/services/review-analysis.service',
);
const { AppError } = require('../src/utils/app-error');
const {
  getProviderTrustScore,
} = require('../src/services/trust-score.service');

const PROVIDER_ID =
  '11111111-1111-4111-8111-111111111111';

const BASE_INPUTS = {
  providerId: PROVIDER_ID,
  averageRating: 4.5,
  reviewCount: 10,
  analyzableReviewCount: 10,
  verificationStatus: 'pending',
  completedBookingCount: 12,
};

beforeEach(() => {
  jest.resetAllMocks();
  providerRepository.findPublicProviderById
    .mockResolvedValue({ id: PROVIDER_ID });
});

describe('getProviderTrustScore', () => {
  test('returns 404 when the provider does not exist', async () => {
    trustScoreRepository.getProviderTrustScoreInputs
      .mockResolvedValue(null);

    await expect(
      getProviderTrustScore(PROVIDER_ID),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'PROVIDER_NOT_FOUND',
    });

    expect(
      trustScoreRepository.getProviderTrustScoreInputs,
    ).toHaveBeenCalledWith(PROVIDER_ID);

    expect(
      reviewAnalysisService.getProviderAnalysisSummary,
    ).not.toHaveBeenCalled();
  });

  test.each([
    'rejected',
    'suspended',
  ])(
    'returns PROVIDER_NOT_AVAILABLE without querying AI for a %s provider',
    async (verificationStatus) => {
      trustScoreRepository.getProviderTrustScoreInputs
        .mockResolvedValue({
          ...BASE_INPUTS,
          verificationStatus,
        });

      await expect(
        getProviderTrustScore(PROVIDER_ID),
      ).rejects.toMatchObject({
        statusCode: 404,
        code: 'PROVIDER_NOT_AVAILABLE',
      });

      expect(
        trustScoreRepository.getProviderTrustScoreInputs,
      ).toHaveBeenCalledWith(PROVIDER_ID);

      expect(
        reviewAnalysisService.getProviderAnalysisSummary,
      ).not.toHaveBeenCalled();
    },
  );

    test('does not calculate a score when the public provider lookup rejects the provider', async () => {
    trustScoreRepository.getProviderTrustScoreInputs
      .mockResolvedValue(BASE_INPUTS);
    providerRepository.findPublicProviderById
      .mockResolvedValue(null);

    await expect(
      getProviderTrustScore(PROVIDER_ID),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'PROVIDER_NOT_AVAILABLE',
    });

    expect(
      providerRepository.findPublicProviderById,
    ).toHaveBeenCalledWith(PROVIDER_ID);
    expect(
      reviewAnalysisService.getProviderAnalysisSummary,
    ).not.toHaveBeenCalled();
  });

  test('does not query AI for a provider with no reviews', async () => {
    trustScoreRepository.getProviderTrustScoreInputs
      .mockResolvedValue({
        providerId: PROVIDER_ID,
        averageRating: null,
        reviewCount: 0,
        analyzableReviewCount: 0,
        verificationStatus: 'verified',
        completedBookingCount: 0,
      });

    const result =
      await getProviderTrustScore(PROVIDER_ID);

    expect(result).toMatchObject({
      score: 20,
      status: 'insufficient_data',
      evidence: {
        analyzableReviewCount: 0,
        analyzedReviewCount: 0,
        positiveSentimentRatio: null,
        suspiciousReviewRatio: null,
      },
    });

    expect(
      reviewAnalysisService.getProviderAnalysisSummary,
    ).not.toHaveBeenCalled();
  });

  test('returns a provisional score when AI is disabled', async () => {
    trustScoreRepository.getProviderTrustScoreInputs
      .mockResolvedValue(BASE_INPUTS);

    reviewAnalysisService.getProviderAnalysisSummary
      .mockRejectedValue(
        new AppError(
          404,
          'REVIEW_ANALYSIS_DISABLED',
          'Review analysis is not enabled.',
        ),
      );

    const result =
      await getProviderTrustScore(PROVIDER_ID);

    expect(result).toMatchObject({
      score: 58,
      status: 'provisional',
      evidence: {
        averageRating: 4.5,
        reviewCount: 10,
        analyzableReviewCount: 10,
        verificationStatus: 'pending',
        completedBookingCount: 12,
        analyzedReviewCount: 0,
        positiveSentimentRatio: null,
        suspiciousReviewRatio: null,
      },
    });

    expect(
      reviewAnalysisService.getProviderAnalysisSummary,
    ).toHaveBeenCalledWith(PROVIDER_ID);
  });

  test('uses completed AI analyses for a final score', async () => {
    trustScoreRepository.getProviderTrustScoreInputs
      .mockResolvedValue({
        providerId: PROVIDER_ID,
        averageRating: 4.8,
        reviewCount: 20,
        analyzableReviewCount: 20,
        verificationStatus: 'verified',
        completedBookingCount: 30,
      });

    reviewAnalysisService.getProviderAnalysisSummary
      .mockResolvedValue({
        completedCount: 20,
        skippedCount: 0,
        sentimentRatios: {
          positive: 0.9,
        },
        suspiciousRatio: 0.05,
        versions: [{}],
      });

    const result =
      await getProviderTrustScore(PROVIDER_ID);

    expect(result).toMatchObject({
      score: 96,
      status: 'final',
      evidence: {
        analyzableReviewCount: 20,
        analyzedReviewCount: 20,
        skippedNoReviewTextCount: 0,
        positiveSentimentRatio: 0.9,
        suspiciousReviewRatio: 0.05,
        analysisCoverage: 1,
      },
    });
  });

  test('keeps a partially analyzed score provisional', async () => {
    trustScoreRepository.getProviderTrustScoreInputs
      .mockResolvedValue(BASE_INPUTS);

    reviewAnalysisService.getProviderAnalysisSummary
      .mockResolvedValue({
        completedCount: 5,
        skippedCount: 0,
        sentimentRatios: {
          positive: 0.8,
        },
        suspiciousRatio: 0.2,
        versions: [{}],
      });

    const result =
      await getProviderTrustScore(PROVIDER_ID);

    expect(result).toMatchObject({
      score: 56,
      status: 'provisional',
      evidence: {
        analyzableReviewCount: 10,
        analyzedReviewCount: 5,
        positiveSentimentRatio: 0.8,
        suspiciousReviewRatio: 0.2,
        analysisCoverage: 0.5,
      },
    });
  });

  test('uses the repository count when rating-only reviews were not queued', async () => {
    trustScoreRepository.getProviderTrustScoreInputs
      .mockResolvedValue({
        ...BASE_INPUTS,
        analyzableReviewCount: 5,
      });

    reviewAnalysisService.getProviderAnalysisSummary
      .mockResolvedValue({
        completedCount: 5,
        skippedCount: 0,
        sentimentRatios: {
          positive: 0.8,
        },
        suspiciousRatio: 0.2,
        versions: [{}],
      });

    const result =
      await getProviderTrustScore(PROVIDER_ID);

    expect(result).toMatchObject({
      score: 55,
      status: 'final',
      evidence: {
        reviewCount: 10,
        analyzableReviewCount: 5,
        analyzedReviewCount: 5,
        skippedNoReviewTextCount: 0,
        analysisCoverage: 1,
      },
    });
  });

  test('uses null ratios when no AI analysis is completed', async () => {
    trustScoreRepository.getProviderTrustScoreInputs
      .mockResolvedValue(BASE_INPUTS);

    reviewAnalysisService.getProviderAnalysisSummary
      .mockResolvedValue({
        completedCount: 0,
        skippedCount: 0,
        sentimentRatios: {
          positive: null,
        },
        suspiciousRatio: null,
        versions: [],
      });

    const result =
      await getProviderTrustScore(PROVIDER_ID);

    expect(result).toMatchObject({
      score: 58,
      status: 'provisional',
      evidence: {
        analyzableReviewCount: 10,
        analyzedReviewCount: 0,
        positiveSentimentRatio: null,
        suspiciousReviewRatio: null,
      },
    });
  });

  test('ignores mixed-version AI evidence and remains provisional', async () => {
    trustScoreRepository.getProviderTrustScoreInputs
      .mockResolvedValue(BASE_INPUTS);

    reviewAnalysisService.getProviderAnalysisSummary
      .mockResolvedValue({
        completedCount: 10,
        skippedCount: 0,
        sentimentRatios: {
          positive: 1,
        },
        suspiciousRatio: 1,
        versions: [{}, {}],
      });

    const result =
      await getProviderTrustScore(PROVIDER_ID);

    expect(result).toMatchObject({
      score: 58,
      status: 'provisional',
      components: {
        sentimentAdjustment: 0,
        suspiciousReviewPenalty: 0,
      },
      evidence: {
        analysisCoverage: 1,
        hasMixedAnalysisVersions: true,
        aiEvidenceApplied: false,
      },
    });
  });

  test('propagates AI errors other than disabled', async () => {
    trustScoreRepository.getProviderTrustScoreInputs
      .mockResolvedValue(BASE_INPUTS);

    const databaseError =
      new Error('review analysis query failed');

    reviewAnalysisService.getProviderAnalysisSummary
      .mockRejectedValue(databaseError);

    await expect(
      getProviderTrustScore(PROVIDER_ID),
    ).rejects.toBe(databaseError);
  });
});