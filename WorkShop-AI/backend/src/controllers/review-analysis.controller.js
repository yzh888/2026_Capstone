const reviewAnalysisService = require('../services/review-analysis.service');

async function getReviewAnalysis(request, response) {
  const analysis = await reviewAnalysisService.getReviewAnalysis(request.validated.params.reviewId);
  response.status(200).json({ analysis });
}

async function getProviderAnalysisSummary(request, response) {
  const summary = await reviewAnalysisService.getProviderAnalysisSummary(
    request.validated.params.providerId,
  );
  response.status(200).json({ summary });
}

module.exports = { getProviderAnalysisSummary, getReviewAnalysis };
