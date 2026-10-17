const trustScoreRepository = require(
  '../repositories/trust-score.repository',
);
const providerRepository = require('../repositories/provider.repository');
const reviewAnalysisService = require(
  './review-analysis.service',
);
const { AppError } = require('../utils/app-error');

const TRUST_SCORE_VERSION = 'trust-score-v1';

const RATING_CONFIDENCE_REVIEW_CAP = 10;
const REVIEW_COUNT_CAP = 20;
const COMPLETED_BOOKING_CAP = 30;
const MAX_PROVISIONAL_SCORE = 85;

const MIN_REVIEWS_FOR_FINAL = 5;
const MIN_ANALYZABLE_REVIEWS_FOR_FINAL = 3;

const VERIFICATION_FACTORS = Object.freeze({
  unverified: 0.2,
  pending: 0.5,
  verified: 1,
  rejected: 0,
  suspended: 0,
});

const NON_PUBLIC_VERIFICATION_STATUSES = new Set([
  'rejected',
  'suspended',
]);

function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

function roundTo(value, decimalPlaces) {
  const multiplier = 10 ** decimalPlaces;
  return Math.round(value * multiplier) / multiplier;
}

function assertNonNegativeInteger(value, fieldName) {
  if (!Number.isInteger(value) || value < 0) {
    throw new TypeError(
      `${fieldName} must be a non-negative integer.`,
    );
  }
}

function assertRatio(value, fieldName) {
  if (
    typeof value !== 'number'
    || !Number.isFinite(value)
    || value < 0
    || value > 1
  ) {
    throw new TypeError(
      `${fieldName} must be a finite number from 0 to 1.`,
    );
  }
}

function calculateProviderTrustScore(input) {
  if (
    !input
    || typeof input !== 'object'
    || Array.isArray(input)
  ) {
    throw new TypeError(
      'Trust score input must be an object.',
    );
  }

  const {
    providerId,
    averageRating = null,
    reviewCount,
    analyzableReviewCount,
    verificationStatus,
    completedBookingCount,
    positiveSentimentRatio = null,
    suspiciousReviewRatio = null,
    analyzedReviewCount = 0,
    skippedNoReviewTextCount = 0,
    hasMixedAnalysisVersions = false,
  } = input;

  if (
    typeof providerId !== 'string'
    || providerId.trim() === ''
  ) {
    throw new TypeError(
      'providerId must be a non-empty string.',
    );
  }

  assertNonNegativeInteger(
    reviewCount,
    'reviewCount',
  );
  assertNonNegativeInteger(
    analyzableReviewCount,
    'analyzableReviewCount',
  );
  assertNonNegativeInteger(
    completedBookingCount,
    'completedBookingCount',
  );
  assertNonNegativeInteger(
    analyzedReviewCount,
    'analyzedReviewCount',
  );
  assertNonNegativeInteger(
    skippedNoReviewTextCount,
    'skippedNoReviewTextCount',
  );

  if (
    analyzableReviewCount > reviewCount
  ) {
    throw new TypeError(
      'analyzableReviewCount cannot be greater than reviewCount.',
    );
  }

  const ratingOnlyReviewCount = reviewCount - analyzableReviewCount;

  if (
    skippedNoReviewTextCount
      > ratingOnlyReviewCount
  ) {
    throw new TypeError(
      'skippedNoReviewTextCount cannot be greater than ratingOnlyReviewCount.',
    );
  }

  if (
    analyzedReviewCount > analyzableReviewCount
  ) {
    throw new TypeError(
      'analyzedReviewCount cannot be greater than analyzableReviewCount.',
    );
  }

  if (
    typeof hasMixedAnalysisVersions !== 'boolean'
  ) {
    throw new TypeError(
      'hasMixedAnalysisVersions must be a boolean.',
    );
  }

  if (
    !Object.prototype.hasOwnProperty.call(
      VERIFICATION_FACTORS,
      verificationStatus,
    )
  ) {
    throw new TypeError(
      'verificationStatus must be unverified, pending, verified, rejected, or suspended.',
    );
  }

  if (reviewCount === 0) {
    if (averageRating !== null) {
      throw new TypeError(
        'averageRating must be null when reviewCount is 0.',
      );
    }
  } else if (
    typeof averageRating !== 'number'
    || !Number.isFinite(averageRating)
    || averageRating < 1
    || averageRating > 5
  ) {
    throw new TypeError(
      'averageRating must be a finite number from 1 to 5 when reviews exist.',
    );
  }

  if (analyzedReviewCount === 0) {
    if (
      positiveSentimentRatio !== null
      || suspiciousReviewRatio !== null
    ) {
      throw new TypeError(
        'AI ratios must be null when analyzedReviewCount is 0.',
      );
    }
  } else {
    assertRatio(
      positiveSentimentRatio,
      'positiveSentimentRatio',
    );
    assertRatio(
      suspiciousReviewRatio,
      'suspiciousReviewRatio',
    );
  }

  const ratingConfidence = Math.min(
    reviewCount / RATING_CONFIDENCE_REVIEW_CAP,
    1,
  );

  const ratingNormalized = reviewCount === 0
    ? 0
    : (averageRating - 1) / 4;

  const ratingPoints =
    35 * ratingNormalized * ratingConfidence;

  const reviewCountPoints =
    10 * Math.min(reviewCount / REVIEW_COUNT_CAP, 1);

  const verificationPoints =
    20 * VERIFICATION_FACTORS[verificationStatus];

  const completedBookingPoints =
    30
    * Math.min(
      completedBookingCount / COMPLETED_BOOKING_CAP,
      1,
    );

  const analysisCoverage =
    analyzableReviewCount === 0
      ? 0
      : analyzedReviewCount / analyzableReviewCount;

  const aiEvidenceApplied =
    analyzedReviewCount > 0
    && !hasMixedAnalysisVersions;

  const effectivePositiveSentimentRatio =
    aiEvidenceApplied
      ? positiveSentimentRatio
      : 0.5;

  const sentimentAdjustment =
    5
    * (2 * effectivePositiveSentimentRatio - 1)
    * analysisCoverage
    * ratingConfidence;

  const effectiveSuspiciousReviewRatio =
    aiEvidenceApplied
      ? suspiciousReviewRatio
      : 0;

  const suspiciousReviewPenalty =
    30
    * effectiveSuspiciousReviewRatio
    * analysisCoverage;

  const rawScore =
    ratingPoints
    + reviewCountPoints
    + verificationPoints
    + completedBookingPoints
    + sentimentAdjustment
    - suspiciousReviewPenalty;

  const boundedScore = clamp(rawScore, 0, 100);

  let status;

  if (
    reviewCount === 0
    && completedBookingCount === 0
  ) {
    status = 'insufficient_data';
  } else if (
    reviewCount < MIN_REVIEWS_FOR_FINAL
    || analyzableReviewCount
      < MIN_ANALYZABLE_REVIEWS_FOR_FINAL
    || analysisCoverage < 1
    || hasMixedAnalysisVersions
  ) {
    status = 'provisional';
  } else {
    status = 'final';
  }

  const provisionalCapApplied =
    status === 'provisional'
    && boundedScore > MAX_PROVISIONAL_SCORE;

  const scoreBeforeRounding =
    status === 'provisional'
      ? Math.min(
        boundedScore,
        MAX_PROVISIONAL_SCORE,
      )
      : boundedScore;

  return {
    providerId,
    score: Math.round(scoreBeforeRounding),
    status,
    version: TRUST_SCORE_VERSION,
    components: {
      ratingPoints: roundTo(ratingPoints, 2),
      reviewCountPoints: roundTo(
        reviewCountPoints,
        2,
      ),
      verificationPoints: roundTo(
        verificationPoints,
        2,
      ),
      completedBookingPoints: roundTo(
        completedBookingPoints,
        2,
      ),
      sentimentAdjustment: roundTo(
        sentimentAdjustment,
        2,
      ),
      suspiciousReviewPenalty: roundTo(
        suspiciousReviewPenalty,
        2,
      ),
    },
    evidence: {
      averageRating,
      reviewCount,
      verificationStatus,
      completedBookingCount,
      positiveSentimentRatio,
      suspiciousReviewRatio,
      analyzedReviewCount,
      skippedNoReviewTextCount,
      analyzableReviewCount,
      analysisCoverage: roundTo(
        analysisCoverage,
        4,
      ),
      ratingConfidence: roundTo(
        ratingConfidence,
        4,
      ),
      hasMixedAnalysisVersions,
      aiEvidenceApplied,
    },
    provisionalCapApplied,
  };
}

async function getProviderTrustScore(providerId) {
  const baseInputs =
    await trustScoreRepository
      .getProviderTrustScoreInputs(providerId);

  if (!baseInputs) {
    throw new AppError(
      404,
      'PROVIDER_NOT_FOUND',
      'Provider profile was not found.',
    );
  }

  if (
    NON_PUBLIC_VERIFICATION_STATUSES.has(
      baseInputs.verificationStatus,
    )
  ) {
    throw new AppError(
      404,
      'PROVIDER_NOT_AVAILABLE',
      'Provider trust score is not publicly available.',
    );
  }

  const publicProvider = await providerRepository.findPublicProviderById(providerId);
  if (!publicProvider) {
    throw new AppError(
      404,
      'PROVIDER_NOT_AVAILABLE',
      'Provider trust score is not publicly available.',
    );
  }

  const analysisInputs = {
    analyzedReviewCount: 0,
    skippedNoReviewTextCount: 0,
    positiveSentimentRatio: null,
    suspiciousReviewRatio: null,
    hasMixedAnalysisVersions: false,
  };

  if (baseInputs.reviewCount > 0) {
    try {
      const summary =
        await reviewAnalysisService
          .getProviderAnalysisSummary(providerId);

      analysisInputs.analyzedReviewCount =
        summary.completedCount;

      analysisInputs.skippedNoReviewTextCount =
        summary.skippedCount;

      analysisInputs.positiveSentimentRatio =
        summary.sentimentRatios.positive;

      analysisInputs.suspiciousReviewRatio =
        summary.suspiciousRatio;

      analysisInputs.hasMixedAnalysisVersions =
        Array.isArray(summary.versions)
        && summary.versions.length > 1;
    } catch (error) {
      if (
        error?.code
        !== 'REVIEW_ANALYSIS_DISABLED'
      ) {
        throw error;
      }
    }
  }

  return calculateProviderTrustScore({
    ...baseInputs,
    ...analysisInputs,
  });
}

module.exports = {
  calculateProviderTrustScore,
  getProviderTrustScore,
  TRUST_SCORE_VERSION,
};