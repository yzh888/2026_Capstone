const trustScoreService = require(
  '../services/trust-score.service',
);

async function getProviderTrustScore(request, response) {
  const result = await trustScoreService.getProviderTrustScore(
      request.validated.params.id,
    );

  response.status(200).json({
    trustScore: {
      providerId: result.providerId,
      score: result.score,
      status: result.status,
      version: result.version,
    },
  });
}

module.exports = { getProviderTrustScore };