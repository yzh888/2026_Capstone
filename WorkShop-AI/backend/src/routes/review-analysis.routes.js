const express = require('express');
const reviewAnalysisController = require('../controllers/review-analysis.controller');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  providerAnalysisSummaryParamsSchema,
  reviewAnalysisParamsSchema,
} = require('../validators/review-analysis.validators');

// Internal moderation data, including raw risk reasons: admin only.
const reviewAnalysisRouter = express.Router();
reviewAnalysisRouter.use(authenticate, requireRole('admin'));

reviewAnalysisRouter.get(
  '/reviews/:reviewId',
  validateRequest({ params: reviewAnalysisParamsSchema }),
  asyncHandler(reviewAnalysisController.getReviewAnalysis),
);

reviewAnalysisRouter.get(
  '/providers/:providerId/summary',
  validateRequest({ params: providerAnalysisSummaryParamsSchema }),
  asyncHandler(reviewAnalysisController.getProviderAnalysisSummary),
);

module.exports = { reviewAnalysisRouter };
