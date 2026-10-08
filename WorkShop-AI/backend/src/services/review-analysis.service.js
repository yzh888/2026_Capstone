const { isReviewAnalysisEnabled } = require('../config/env');
const reviewAnalysisRepository = require('../repositories/review-analysis.repository');
const { AppError } = require('../utils/app-error');
const { SENTIMENTS, parseAnalysisResponse } = require('../validators/review-analysis.validators');

const CONTRACT_VERSION = '1.0';
const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [30_000, 120_000];
const MAX_RETRY_DELAY_MS = 10 * 60_000;
const SKIP_REASONS = Object.freeze({ NO_REVIEW_TEXT: 'NO_REVIEW_TEXT' });

function ensureEnabled() {
  if (!isReviewAnalysisEnabled()) {
    throw new AppError(404, 'REVIEW_ANALYSIS_DISABLED', 'Review analysis is not enabled.');
  }
}

// minutesAfterBookingCompletion stays null until bookings record a real completion time.
function buildAnalysisInput(review) {
  return {
    contractVersion: CONTRACT_VERSION,
    reviewId: review.id,
    reviewText: review.review_text,
    ratings: {
      overall: review.overall_rating,
      serviceQuality: review.service_quality_rating,
      communication: review.communication_rating,
      priceSatisfaction: review.price_satisfaction_rating,
      punctuality: review.punctuality_rating,
    },
    signals: {
      minutesAfterBookingCompletion: null,
      reviewerPreviousReviewCount: review.reviewer_previous_review_count,
      providerReviewsLast24Hours: review.provider_reviews_last_24_hours,
    },
  };
}

function taskForReview(review) {
  if (review.review_text === null || review.review_text.trim() === '') {
    return { status: 'skipped', skipReason: SKIP_REASONS.NO_REVIEW_TEXT, inputPayload: null };
  }
  return { status: 'pending', skipReason: null, inputPayload: buildAnalysisInput(review) };
}

// Call inside the review creation transaction with the same client. Errors are
// not caught, so a failed task insert rolls the review back too.
async function enqueueReviewAnalysis(reviewId, client) {
  if (!isReviewAnalysisEnabled()) {
    return { outcome: 'disabled', analysis: null };
  }

  const existing = await reviewAnalysisRepository.findAnalysisByReviewId(reviewId, client);
  if (existing) {
    return { outcome: 'existing', analysis: existing };
  }

  const review = await reviewAnalysisRepository.findReviewForAnalysis(reviewId, client);
  if (!review) {
    throw new AppError(404, 'REVIEW_NOT_FOUND', 'Review was not found.');
  }

  const inserted = await reviewAnalysisRepository.insertAnalysisTask(
    { reviewId, contractVersion: CONTRACT_VERSION, ...taskForReview(review) },
    client,
  );
  if (inserted) {
    return { outcome: 'created', analysis: inserted };
  }

  return {
    outcome: 'existing',
    analysis: await reviewAnalysisRepository.findAnalysisByReviewId(reviewId, client),
  };
}

function retryDelayMs(attemptCount, retryAfterMs) {
  if (Number.isFinite(retryAfterMs)) {
    return Math.min(Math.max(retryAfterMs, 0), MAX_RETRY_DELAY_MS);
  }
  return RETRY_DELAYS_MS[Math.min(attemptCount, RETRY_DELAYS_MS.length) - 1];
}

function errorCodeOf(error) {
  return String(error?.code || 'UNEXPECTED_ERROR').slice(0, 60);
}

async function recordFailure(task, error, signal) {
  if (signal?.aborted) {
    const released = await reviewAnalysisRepository.releaseTask(task.id, task.claimToken);
    return released ? 'released' : 'stale';
  }

  const code = errorCodeOf(error);
  if (error?.retryable === true && task.attemptCount < MAX_ATTEMPTS) {
    const delay = retryDelayMs(task.attemptCount, error.retryAfterMs);
    const scheduled = await reviewAnalysisRepository.scheduleRetry(task.id, task.claimToken, code, delay);
    return scheduled ? 'retry' : 'stale';
  }

  const failed = await reviewAnalysisRepository.failTask(task.id, task.claimToken, code);
  return failed ? 'failed' : 'stale';
}

// Handles one claimed task; returns completed, retry, failed, released or stale.
async function processClaimedTask(task, { analyze, riskThreshold, riskPolicyVersion, signal }) {
  let result;
  try {
    const body = await analyze(task.inputPayload, { signal });
    result = parseAnalysisResponse(body, task.reviewId);
  } catch (error) {
    return recordFailure(task, error, signal);
  }

  const saved = await reviewAnalysisRepository.completeTask(task.id, task.claimToken, {
    sentiment: result.sentiment,
    sentimentScore: result.sentimentScore,
    complaints: result.complaints,
    strengths: result.strengths,
    fakeRiskScore: result.fakeRiskScore,
    isSuspicious: result.fakeRiskScore >= riskThreshold,
    serviceReportedSuspicious: result.suspicious,
    suspiciousReasons: result.suspiciousReasons,
    modelVersion: result.modelVersion,
    riskThreshold,
    riskPolicyVersion,
  });
  return saved ? 'completed' : 'stale';
}

function toAnalysisView(analysis) {
  return {
    reviewId: analysis.reviewId,
    status: analysis.status,
    skipReason: analysis.skipReason,
    contractVersion: analysis.contractVersion,
    sentiment: analysis.sentiment,
    sentimentScore: analysis.sentimentScore,
    complaints: analysis.complaints,
    strengths: analysis.strengths,
    fakeRiskScore: analysis.fakeRiskScore,
    isSuspicious: analysis.isSuspicious,
    serviceReportedSuspicious: analysis.serviceReportedSuspicious,
    suspiciousReasons: analysis.suspiciousReasons,
    modelVersion: analysis.modelVersion,
    riskThreshold: analysis.riskThreshold,
    riskPolicyVersion: analysis.riskPolicyVersion,
    attemptCount: analysis.attemptCount,
    nextAttemptAt: analysis.status === 'pending' ? analysis.nextAttemptAt : null,
    lastErrorCode: analysis.lastErrorCode,
    analyzedAt: analysis.analyzedAt,
    createdAt: analysis.createdAt,
    updatedAt: analysis.updatedAt,
  };
}

async function getReviewAnalysis(reviewId, client) {
  ensureEnabled();

  const analysis = await reviewAnalysisRepository.findAnalysisByReviewId(reviewId, client);
  if (analysis) return toAnalysisView(analysis);

  if (!(await reviewAnalysisRepository.reviewExists(reviewId, client))) {
    throw new AppError(404, 'REVIEW_NOT_FOUND', 'Review was not found.');
  }
  return { reviewId, status: 'not_queued' };
}

function ratio(count, denominator) {
  if (denominator === 0) return null;
  return Number((count / denominator).toFixed(4));
}

// Ratios and the average use completed analyses only (see the integration doc).
async function getProviderAnalysisSummary(providerId, client) {
  ensureEnabled();

  if (!(await reviewAnalysisRepository.providerExists(providerId, client))) {
    throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider was not found.');
  }

  const counts = await reviewAnalysisRepository.getProviderAnalysisCounts(providerId, client);
  const versions = await reviewAnalysisRepository.listProviderAnalysisVersions(providerId, client);
  const completed = counts.completed_count;

  const sentimentCounts = Object.fromEntries(
    SENTIMENTS.map((sentiment) => [sentiment, counts[`${sentiment}_count`]]),
  );
  const sentimentRatios = Object.fromEntries(
    SENTIMENTS.map((sentiment) => [sentiment, ratio(sentimentCounts[sentiment], completed)]),
  );

  return {
    providerId,
    totalReviewCount: counts.total_review_count,
    completedCount: completed,
    pendingCount: counts.pending_count,
    processingCount: counts.processing_count,
    failedCount: counts.failed_count,
    skippedCount: counts.skipped_count,
    notQueuedCount: counts.not_queued_count,
    analysisCoverage: ratio(completed, counts.total_review_count),
    sentimentCounts,
    sentimentRatios,
    suspiciousCount: counts.suspicious_count,
    suspiciousRatio: ratio(counts.suspicious_count, completed),
    averageFakeRiskScore:
      completed === 0 || counts.average_fake_risk_score === null
        ? null
        : Number(Number(counts.average_fake_risk_score).toFixed(4)),
    ratioDenominator: 'completedCount',
    versions,
  };
}

module.exports = {
  CONTRACT_VERSION,
  MAX_ATTEMPTS,
  SKIP_REASONS,
  buildAnalysisInput,
  enqueueReviewAnalysis,
  getProviderAnalysisSummary,
  getReviewAnalysis,
  processClaimedTask,
  retryDelayMs,
};
