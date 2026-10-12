const { z } = require('zod');
const { uuidSchema } = require('./common.validators');

const SUPPORTED_CONTRACT_VERSIONS = ['1.0'];
const SENTIMENTS = ['positive', 'negative', 'neutral', 'mixed'];

const MAX_LABELS = 20;
const MAX_LABEL_LENGTH = 100;
const MAX_REASONS = 20;
const MAX_REASON_LENGTH = 300;
const MAX_MODEL_VERSION_LENGTH = 100;

const scoreSchema = z.number().finite().min(0).max(1);

function textListSchema(maxItems, maxLength) {
  return z.array(z.string().trim().min(1).max(maxLength)).max(maxItems);
}

const analysisResponseSchema = z
  .object({
    contractVersion: z.string(),
    reviewId: uuidSchema,
    sentiment: z.enum(SENTIMENTS),
    sentimentScore: scoreSchema,
    complaints: textListSchema(MAX_LABELS, MAX_LABEL_LENGTH),
    strengths: textListSchema(MAX_LABELS, MAX_LABEL_LENGTH),
    fakeRiskScore: scoreSchema,
    suspicious: z.boolean(),
    suspiciousReasons: textListSchema(MAX_REASONS, MAX_REASON_LENGTH),
    modelVersion: z.string().trim().min(1).max(MAX_MODEL_VERSION_LENGTH),
  })
  .strict();

function invalidResponse(code, message) {
  const error = new Error(message);
  error.code = code;
  error.retryable = false;
  return error;
}

// Invalid responses are not retried: the same input would give the same answer.
function parseAnalysisResponse(body, expectedReviewId) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw invalidResponse('INVALID_RESPONSE', 'The analysis response is not a JSON object.');
  }

  if (!SUPPORTED_CONTRACT_VERSIONS.includes(body.contractVersion)) {
    throw invalidResponse(
      'UNSUPPORTED_CONTRACT_VERSION',
      `Unsupported analysis contract version: ${String(body.contractVersion)}.`,
    );
  }

  const result = analysisResponseSchema.safeParse(body);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.') || '(root)');
    throw invalidResponse('INVALID_RESPONSE', `Invalid analysis response fields: ${fields.join(', ')}.`);
  }

  if (result.data.reviewId !== expectedReviewId) {
    throw invalidResponse('REVIEW_ID_MISMATCH', 'The analysis response is for a different review.');
  }

  return result.data;
}

const reviewAnalysisParamsSchema = z.object({ reviewId: uuidSchema }).strict();
const providerAnalysisSummaryParamsSchema = z.object({ providerId: uuidSchema }).strict();

module.exports = {
  SENTIMENTS,
  SUPPORTED_CONTRACT_VERSIONS,
  parseAnalysisResponse,
  providerAnalysisSummaryParamsSchema,
  reviewAnalysisParamsSchema,
};
