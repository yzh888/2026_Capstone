const { getPool } = require('../config/database');

function queryable(client) {
  return client || getPool();
}

function numberOrNull(value) {
  return value === null || value === undefined ? null : Number(value);
}

function mapAnalysis(row) {
  return {
    id: row.id,
    reviewId: row.review_id,
    status: row.status,
    skipReason: row.skip_reason,
    contractVersion: row.contract_version,
    inputPayload: row.input_payload,
    sentiment: row.sentiment,
    sentimentScore: numberOrNull(row.sentiment_score),
    complaints: row.complaints,
    strengths: row.strengths,
    fakeRiskScore: numberOrNull(row.fake_risk_score),
    isSuspicious: row.is_suspicious,
    serviceReportedSuspicious: row.service_reported_suspicious,
    suspiciousReasons: row.suspicious_reasons,
    modelVersion: row.model_version,
    riskThreshold: numberOrNull(row.risk_threshold),
    riskPolicyVersion: row.risk_policy_version,
    attemptCount: row.attempt_count,
    nextAttemptAt: row.next_attempt_at,
    leaseExpiresAt: row.lease_expires_at,
    claimToken: row.claim_token,
    lastErrorCode: row.last_error_code,
    analyzedAt: row.analyzed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Counts only reviews created strictly before this one; equal timestamps are excluded.
async function findReviewForAnalysis(reviewId, client) {
  const result = await queryable(client).query(
    `
      SELECT
        r.id,
        r.provider_id,
        r.review_text,
        r.overall_rating,
        r.service_quality_rating,
        r.communication_rating,
        r.price_satisfaction_rating,
        r.punctuality_rating,
        r.created_at,
        (
          SELECT COUNT(*)::int
          FROM reviews earlier
          WHERE earlier.customer_id = r.customer_id
            AND earlier.id <> r.id
            AND earlier.created_at < r.created_at
        ) AS reviewer_previous_review_count,
        (
          SELECT COUNT(*)::int
          FROM reviews recent
          WHERE recent.provider_id = r.provider_id
            AND recent.id <> r.id
            AND recent.created_at < r.created_at
            AND recent.created_at >= r.created_at - INTERVAL '24 hours'
        ) AS provider_reviews_last_24_hours
      FROM reviews r
      WHERE r.id = $1
    `,
    [reviewId],
  );
  return result.rows[0] || null;
}

async function reviewExists(reviewId, client) {
  const result = await queryable(client).query('SELECT 1 FROM reviews WHERE id = $1', [reviewId]);
  return result.rowCount > 0;
}

async function providerExists(providerId, client) {
  const result = await queryable(client).query('SELECT 1 FROM providers WHERE id = $1', [providerId]);
  return result.rowCount > 0;
}

async function findAnalysisByReviewId(reviewId, client) {
  const result = await queryable(client).query(
    'SELECT * FROM review_analyses WHERE review_id = $1',
    [reviewId],
  );
  return result.rows[0] ? mapAnalysis(result.rows[0]) : null;
}

// Returns null when a task already exists; the existing row is not changed.
async function insertAnalysisTask(task, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO review_analyses (review_id, status, skip_reason, contract_version, input_payload)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (review_id) DO NOTHING
      RETURNING *
    `,
    [task.reviewId, task.status, task.skipReason, task.contractVersion, task.inputPayload],
  );
  return result.rows[0] ? mapAnalysis(result.rows[0]) : null;
}

// Processing rows whose lease expired after their last allowed attempt are
// failed here, so a crash during the final attempt cannot leave them stuck.
async function failExhaustedExpiredTasks(maxAttempts, client) {
  const result = await queryable(client).query(
    `
      UPDATE review_analyses
      SET status = 'failed',
          last_error_code = 'LEASE_EXPIRED',
          claim_token = NULL,
          lease_expires_at = NULL
      WHERE status = 'processing'
        AND lease_expires_at <= NOW()
        AND attempt_count >= $1
    `,
    [maxAttempts],
  );
  return result.rowCount;
}

// One statement, so the claim commits before any external call. SKIP LOCKED
// keeps concurrent workers from claiming the same row.
async function claimDueTasks({ limit, leaseMs, maxAttempts }, client) {
  const result = await queryable(client).query(
    `
      WITH due AS (
        SELECT id
        FROM review_analyses
        WHERE attempt_count < $3
          AND (
            (status = 'pending' AND next_attempt_at <= NOW())
            OR (status = 'processing' AND lease_expires_at <= NOW())
          )
        ORDER BY next_attempt_at, id
        LIMIT $1
        FOR UPDATE SKIP LOCKED
      )
      UPDATE review_analyses analysis
      SET status = 'processing',
          claim_token = gen_random_uuid(),
          lease_expires_at = NOW() + ($2::int * INTERVAL '1 millisecond'),
          attempt_count = analysis.attempt_count + 1
      FROM due
      WHERE analysis.id = due.id
      RETURNING analysis.*
    `,
    [limit, leaseMs, maxAttempts],
  );
  return result.rows.map(mapAnalysis);
}

// The updates below only apply while the row is still processing under the same
// claim token, so a late response from an older attempt changes nothing.
async function completeTask(id, claimToken, result, client) {
  const updated = await queryable(client).query(
    `
      UPDATE review_analyses
      SET status = 'completed',
          sentiment = $3,
          sentiment_score = $4,
          complaints = $5,
          strengths = $6,
          fake_risk_score = $7,
          is_suspicious = $8,
          service_reported_suspicious = $9,
          suspicious_reasons = $10,
          model_version = $11,
          risk_threshold = $12,
          risk_policy_version = $13,
          analyzed_at = NOW(),
          last_error_code = NULL,
          claim_token = NULL,
          lease_expires_at = NULL
      WHERE id = $1
        AND status = 'processing'
        AND claim_token = $2
    `,
    [
      id,
      claimToken,
      result.sentiment,
      result.sentimentScore,
      result.complaints,
      result.strengths,
      result.fakeRiskScore,
      result.isSuspicious,
      result.serviceReportedSuspicious,
      result.suspiciousReasons,
      result.modelVersion,
      result.riskThreshold,
      result.riskPolicyVersion,
    ],
  );
  return updated.rowCount === 1;
}

async function scheduleRetry(id, claimToken, errorCode, delayMs, client) {
  const updated = await queryable(client).query(
    `
      UPDATE review_analyses
      SET status = 'pending',
          next_attempt_at = NOW() + ($4::int * INTERVAL '1 millisecond'),
          last_error_code = $3,
          claim_token = NULL,
          lease_expires_at = NULL
      WHERE id = $1
        AND status = 'processing'
        AND claim_token = $2
    `,
    [id, claimToken, errorCode, delayMs],
  );
  return updated.rowCount === 1;
}

async function failTask(id, claimToken, errorCode, client) {
  const updated = await queryable(client).query(
    `
      UPDATE review_analyses
      SET status = 'failed',
          last_error_code = $3,
          claim_token = NULL,
          lease_expires_at = NULL
      WHERE id = $1
        AND status = 'processing'
        AND claim_token = $2
    `,
    [id, claimToken, errorCode],
  );
  return updated.rowCount === 1;
}

// Shutdown cancelled the request, so the attempt is given back.
async function releaseTask(id, claimToken, client) {
  const updated = await queryable(client).query(
    `
      UPDATE review_analyses
      SET status = 'pending',
          next_attempt_at = NOW(),
          attempt_count = GREATEST(attempt_count - 1, 0),
          last_error_code = 'WORKER_SHUTDOWN',
          claim_token = NULL,
          lease_expires_at = NULL
      WHERE id = $1
        AND status = 'processing'
        AND claim_token = $2
    `,
    [id, claimToken],
  );
  return updated.rowCount === 1;
}

async function getProviderAnalysisCounts(providerId, client) {
  const result = await queryable(client).query(
    `
      SELECT
        COUNT(r.id)::int AS total_review_count,
        COUNT(*) FILTER (WHERE a.status = 'completed')::int AS completed_count,
        COUNT(*) FILTER (WHERE a.status = 'pending')::int AS pending_count,
        COUNT(*) FILTER (WHERE a.status = 'processing')::int AS processing_count,
        COUNT(*) FILTER (WHERE a.status = 'failed')::int AS failed_count,
        COUNT(*) FILTER (WHERE a.status = 'skipped')::int AS skipped_count,
        COUNT(r.id) FILTER (WHERE a.id IS NULL)::int AS not_queued_count,
        COUNT(*) FILTER (WHERE a.status = 'completed' AND a.sentiment = 'positive')::int AS positive_count,
        COUNT(*) FILTER (WHERE a.status = 'completed' AND a.sentiment = 'negative')::int AS negative_count,
        COUNT(*) FILTER (WHERE a.status = 'completed' AND a.sentiment = 'neutral')::int AS neutral_count,
        COUNT(*) FILTER (WHERE a.status = 'completed' AND a.sentiment = 'mixed')::int AS mixed_count,
        COUNT(*) FILTER (WHERE a.status = 'completed' AND a.is_suspicious)::int AS suspicious_count,
        AVG(a.fake_risk_score) FILTER (WHERE a.status = 'completed') AS average_fake_risk_score
      FROM reviews r
      LEFT JOIN review_analyses a ON a.review_id = r.id
      WHERE r.provider_id = $1
    `,
    [providerId],
  );
  return result.rows[0];
}

async function listProviderAnalysisVersions(providerId, client) {
  const result = await queryable(client).query(
    `
      SELECT
        a.contract_version,
        a.model_version,
        a.risk_policy_version,
        a.risk_threshold,
        COUNT(*)::int AS completed_count
      FROM review_analyses a
      JOIN reviews r ON r.id = a.review_id
      WHERE r.provider_id = $1
        AND a.status = 'completed'
      GROUP BY a.contract_version, a.model_version, a.risk_policy_version, a.risk_threshold
      ORDER BY completed_count DESC, a.model_version, a.risk_policy_version
    `,
    [providerId],
  );
  return result.rows.map((row) => ({
    contractVersion: row.contract_version,
    modelVersion: row.model_version,
    riskPolicyVersion: row.risk_policy_version,
    riskThreshold: numberOrNull(row.risk_threshold),
    completedCount: row.completed_count,
  }));
}

module.exports = {
  claimDueTasks,
  completeTask,
  failExhaustedExpiredTasks,
  failTask,
  findAnalysisByReviewId,
  findReviewForAnalysis,
  getProviderAnalysisCounts,
  insertAnalysisTask,
  listProviderAnalysisVersions,
  providerExists,
  releaseTask,
  reviewExists,
  scheduleRetry,
};
