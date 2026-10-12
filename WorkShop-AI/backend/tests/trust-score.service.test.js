const {
  calculateProviderTrustScore,
  TRUST_SCORE_VERSION,
} = require('../src/services/trust-score.service');

const PROVIDER_ID =
  '11111111-1111-4111-8111-111111111111';

function trustScoreInput(overrides = {}) {
  return {
    providerId: PROVIDER_ID,
    averageRating: null,
    reviewCount: 0,
    analyzableReviewCount: 0,
    verificationStatus: 'unverified',
    completedBookingCount: 0,
    positiveSentimentRatio: null,
    suspiciousReviewRatio: null,
    analyzedReviewCount: 0,
    skippedNoReviewTextCount: 0,
    hasMixedAnalysisVersions: false,
    ...overrides,
  };
}

describe('calculateProviderTrustScore', () => {
  test('exports the expected formula version', () => {
    expect(TRUST_SCORE_VERSION).toBe('trust-score-v1');
  });

  test('returns insufficient_data for a new verified provider', () => {
    const result = calculateProviderTrustScore(
      trustScoreInput({
        verificationStatus: 'verified',
      }),
    );

    expect(result).toMatchObject({
      providerId: PROVIDER_ID,
      score: 20,
      status: 'insufficient_data',
      version: 'trust-score-v1',
      provisionalCapApplied: false,
    });

    expect(result.components).toEqual({
      ratingPoints: 0,
      reviewCountPoints: 0,
      verificationPoints: 20,
      completedBookingPoints: 0,
      sentimentAdjustment: 0,
      suspiciousReviewPenalty: 0,
    });

    expect(result.evidence).toMatchObject({
      averageRating: null,
      reviewCount: 0,
      analyzableReviewCount: 0,
      completedBookingCount: 0,
      analyzedReviewCount: 0,
      skippedNoReviewTextCount: 0,
      analysisCoverage: 0,
      ratingConfidence: 0,
      aiEvidenceApplied: false,
    });
  });

  test('reduces the influence of a single five-star review', () => {
    const result = calculateProviderTrustScore(
      trustScoreInput({
        averageRating: 5,
        reviewCount: 1,
        analyzableReviewCount: 1,
        verificationStatus: 'verified',
        completedBookingCount: 1,
      }),
    );

    expect(result.score).toBe(25);
    expect(result.status).toBe('provisional');
    expect(result.provisionalCapApplied).toBe(false);

    expect(result.components).toMatchObject({
      ratingPoints: 3.5,
      reviewCountPoints: 0.5,
      verificationPoints: 20,
      completedBookingPoints: 1,
      sentimentAdjustment: 0,
      suspiciousReviewPenalty: 0,
    });

    expect(result.evidence.ratingConfidence).toBe(0.1);
  });

  test('calculates the agreed mature-provider example', () => {
    const result = calculateProviderTrustScore(
      trustScoreInput({
        averageRating: 4.8,
        reviewCount: 20,
        analyzableReviewCount: 20,
        verificationStatus: 'verified',
        completedBookingCount: 30,
        positiveSentimentRatio: 0.9,
        suspiciousReviewRatio: 0.05,
        analyzedReviewCount: 20,
      }),
    );

    expect(result).toMatchObject({
      providerId: PROVIDER_ID,
      score: 96,
      status: 'final',
      version: 'trust-score-v1',
      provisionalCapApplied: false,
    });

    expect(result.components).toEqual({
      ratingPoints: 33.25,
      reviewCountPoints: 10,
      verificationPoints: 20,
      completedBookingPoints: 30,
      sentimentAdjustment: 4,
      suspiciousReviewPenalty: 1.5,
    });

    expect(result.evidence).toMatchObject({
      analyzableReviewCount: 20,
      analysisCoverage: 1,
      ratingConfidence: 1,
      aiEvidenceApplied: true,
    });
  });

  test('caps a high score at 85 while AI analysis is missing', () => {
    const result = calculateProviderTrustScore(
      trustScoreInput({
        averageRating: 5,
        reviewCount: 20,
        analyzableReviewCount: 20,
        verificationStatus: 'verified',
        completedBookingCount: 30,
      }),
    );

    expect(result.score).toBe(85);
    expect(result.status).toBe('provisional');
    expect(result.provisionalCapApplied).toBe(true);
    expect(result.components.sentimentAdjustment).toBe(0);
    expect(result.components.suspiciousReviewPenalty).toBe(0);
    expect(result.evidence.analysisCoverage).toBe(0);
  });

  test('weights partial AI results by analysis coverage', () => {
    const result = calculateProviderTrustScore(
      trustScoreInput({
        averageRating: 4,
        reviewCount: 10,
        analyzableReviewCount: 10,
        verificationStatus: 'verified',
        completedBookingCount: 10,
        positiveSentimentRatio: 1,
        suspiciousReviewRatio: 0.2,
        analyzedReviewCount: 5,
      }),
    );

    expect(result.score).toBe(61);
    expect(result.status).toBe('provisional');
    expect(result.provisionalCapApplied).toBe(false);

    expect(result.components).toMatchObject({
      ratingPoints: 26.25,
      reviewCountPoints: 5,
      verificationPoints: 20,
      completedBookingPoints: 10,
      sentimentAdjustment: 2.5,
      suspiciousReviewPenalty: 3,
    });

    expect(result.evidence.analysisCoverage).toBe(0.5);
  });

  test('excludes rating-only reviews from the AI coverage denominator', () => {
    const result = calculateProviderTrustScore(
      trustScoreInput({
        averageRating: 4,
        reviewCount: 10,
        analyzableReviewCount: 5,
        verificationStatus: 'verified',
        completedBookingCount: 10,
        positiveSentimentRatio: 1,
        suspiciousReviewRatio: 0.2,
        analyzedReviewCount: 5,
        skippedNoReviewTextCount: 0,
      }),
    );

    expect(result.score).toBe(60);
    expect(result.status).toBe('final');

    expect(result.evidence).toMatchObject({
      reviewCount: 10,
      analyzableReviewCount: 5,
      analyzedReviewCount: 5,
      skippedNoReviewTextCount: 0,
      analysisCoverage: 1,
    });
  });

  test('marks the exact V1 minimum counts as final when coverage is complete', () => {
    const result = calculateProviderTrustScore(
      trustScoreInput({
        averageRating: 4,
        reviewCount: 5,
        analyzableReviewCount: 3,
        verificationStatus: 'verified',
        completedBookingCount: 5,
        positiveSentimentRatio: 0.5,
        suspiciousReviewRatio: 0,
        analyzedReviewCount: 3,
      }),
    );

    expect(result).toMatchObject({
      score: 41,
      status: 'final',
    });

    expect(result.evidence).toMatchObject({
      reviewCount: 5,
      analyzableReviewCount: 3,
      analyzedReviewCount: 3,
      analysisCoverage: 1,
      hasMixedAnalysisVersions: false,
    });
  });

  test.each([
    {
      caseName: 'there are only four total reviews',
      overrides: {
        averageRating: 4,
        reviewCount: 4,
        analyzableReviewCount: 3,
        verificationStatus: 'verified',
        completedBookingCount: 4,
        positiveSentimentRatio: 0.5,
        suspiciousReviewRatio: 0,
        analyzedReviewCount: 3,
      },
    },
    {
      caseName: 'there are only two analyzable reviews',
      overrides: {
        averageRating: 4,
        reviewCount: 5,
        analyzableReviewCount: 2,
        verificationStatus: 'verified',
        completedBookingCount: 5,
        positiveSentimentRatio: 0.5,
        suspiciousReviewRatio: 0,
        analyzedReviewCount: 2,
      },
    },
  ])(
    'keeps the score provisional when $caseName',
    ({ overrides }) => {
      const result = calculateProviderTrustScore(
        trustScoreInput(overrides),
      );

      expect(result.status).toBe('provisional');

      expect(result.evidence).toMatchObject({
        analysisCoverage: 1,
        hasMixedAnalysisVersions: false,
      });
    },
  );

  test('keeps a provider with only rating-only reviews provisional', () => {
    const result = calculateProviderTrustScore(
      trustScoreInput({
        averageRating: 5,
        reviewCount: 5,
        analyzableReviewCount: 0,
        verificationStatus: 'verified',
        completedBookingCount: 5,
      }),
    );

    expect(result.status).toBe('provisional');
    expect(result.evidence.analysisCoverage).toBe(0);
    expect(result.evidence.analyzableReviewCount).toBe(0);
    expect(result.components.sentimentAdjustment).toBe(0);
    expect(result.components.suspiciousReviewPenalty).toBe(0);
  });

  test('keeps mixed-version AI evidence neutral and provisional', () => {
    const result = calculateProviderTrustScore(
      trustScoreInput({
        averageRating: 5,
        reviewCount: 5,
        analyzableReviewCount: 5,
        verificationStatus: 'verified',
        completedBookingCount: 30,
        positiveSentimentRatio: 1,
        suspiciousReviewRatio: 1,
        analyzedReviewCount: 5,
        hasMixedAnalysisVersions: true,
      }),
    );

    expect(result.score).toBe(70);
    expect(result.status).toBe('provisional');
    expect(result.components.sentimentAdjustment).toBe(0);
    expect(result.components.suspiciousReviewPenalty).toBe(0);

    expect(result.evidence).toMatchObject({
      hasMixedAnalysisVersions: true,
      aiEvidenceApplied: false,
      analysisCoverage: 1,
    });
  });

  test('caps review and completed-booking contributions', () => {
    const result = calculateProviderTrustScore(
      trustScoreInput({
        averageRating: 3,
        reviewCount: 100,
        analyzableReviewCount: 100,
        verificationStatus: 'unverified',
        completedBookingCount: 100,
        positiveSentimentRatio: 0.5,
        suspiciousReviewRatio: 0,
        analyzedReviewCount: 100,
      }),
    );

    expect(result.components.ratingPoints).toBe(17.5);
    expect(result.components.reviewCountPoints).toBe(10);
    expect(result.components.completedBookingPoints).toBe(30);
    expect(result.evidence.ratingConfidence).toBe(1);
  });

  test('clamps a negative raw score to 0', () => {
    const result = calculateProviderTrustScore(
      trustScoreInput({
        averageRating: 1,
        reviewCount: 20,
        analyzableReviewCount: 20,
        verificationStatus: 'unverified',
        completedBookingCount: 0,
        positiveSentimentRatio: 0,
        suspiciousReviewRatio: 1,
        analyzedReviewCount: 20,
      }),
    );

    expect(result.score).toBe(0);
    expect(result.status).toBe('final');
    expect(result.components.sentimentAdjustment).toBe(-5);
    expect(result.components.suspiciousReviewPenalty).toBe(30);
  });

  test('returns exactly 100 for maximum positive evidence', () => {
    const result = calculateProviderTrustScore(
      trustScoreInput({
        averageRating: 5,
        reviewCount: 20,
        analyzableReviewCount: 20,
        verificationStatus: 'verified',
        completedBookingCount: 30,
        positiveSentimentRatio: 1,
        suspiciousReviewRatio: 0,
        analyzedReviewCount: 20,
      }),
    );

    expect(result.score).toBe(100);
    expect(result.status).toBe('final');
  });

  test('returns the same result and does not mutate its input', () => {
    const input = trustScoreInput({
      averageRating: 4.5,
      reviewCount: 10,
      analyzableReviewCount: 10,
      verificationStatus: 'pending',
      completedBookingCount: 12,
      positiveSentimentRatio: 0.75,
      suspiciousReviewRatio: 0.1,
      analyzedReviewCount: 10,
    });

    const originalInput = { ...input };

    const firstResult =
      calculateProviderTrustScore(input);
    const secondResult =
      calculateProviderTrustScore(input);

    expect(firstResult).toEqual(secondResult);
    expect(input).toEqual(originalInput);
  });

  test.each([
    [
      'a null input',
      null,
      /input must be an object/i,
    ],
    [
      'a negative review count',
      trustScoreInput({ reviewCount: -1 }),
      /reviewCount/i,
    ],
    [
      'a negative analyzable review count',
      trustScoreInput({ analyzableReviewCount: -1 }),
      /analyzableReviewCount/i,
    ],
    [
      'more analyzable reviews than total reviews',
      trustScoreInput({
        averageRating: 4,
        reviewCount: 1,
        analyzableReviewCount: 2,
      }),
      /analyzableReviewCount/i,
    ],
    [
      'a non-integer completed booking count',
      trustScoreInput({ completedBookingCount: 1.5 }),
      /completedBookingCount/i,
    ],
    [
      'an unknown verification status',
      trustScoreInput({ verificationStatus: 'unknown' }),
      /verificationStatus/i,
    ],
    [
      'a rating when no reviews exist',
      trustScoreInput({ averageRating: 5 }),
      /averageRating/i,
    ],
    [
      'a missing rating when reviews exist',
      trustScoreInput({
        reviewCount: 1,
        analyzableReviewCount: 1,
      }),
      /averageRating/i,
    ],
    [
      'more analyzed reviews than analyzable reviews',
      trustScoreInput({
        averageRating: 4,
        reviewCount: 2,
        analyzableReviewCount: 1,
        analyzedReviewCount: 2,
      }),
      /analyzedReviewCount/i,
    ],
    [
      'more skipped reviews than rating-only reviews',
      trustScoreInput({
        averageRating: 4,
        reviewCount: 1,
        analyzableReviewCount: 1,
        skippedNoReviewTextCount: 1,
      }),
      /skippedNoReviewTextCount/i,
    ],
    [
      'AI ratios when no reviews were analyzed',
      trustScoreInput({
        positiveSentimentRatio: 0.5,
        suspiciousReviewRatio: 0,
      }),
      /AI ratios/i,
    ],
    [
      'a sentiment ratio outside 0 to 1',
      trustScoreInput({
        averageRating: 4,
        reviewCount: 1,
        analyzableReviewCount: 1,
        analyzedReviewCount: 1,
        positiveSentimentRatio: 1.1,
        suspiciousReviewRatio: 0,
      }),
      /positiveSentimentRatio/i,
    ],
    [
      'a suspicious ratio outside 0 to 1',
      trustScoreInput({
        averageRating: 4,
        reviewCount: 1,
        analyzableReviewCount: 1,
        analyzedReviewCount: 1,
        positiveSentimentRatio: 0.8,
        suspiciousReviewRatio: -0.1,
      }),
      /suspiciousReviewRatio/i,
    ],
    [
      'a non-boolean mixed-version flag',
      trustScoreInput({
        hasMixedAnalysisVersions: 'yes',
      }),
      /hasMixedAnalysisVersions/i,
    ],
  ])('rejects %s', (_description, input, expectedMessage) => {
    expect(() => calculateProviderTrustScore(input))
      .toThrow(expectedMessage);
  });
});