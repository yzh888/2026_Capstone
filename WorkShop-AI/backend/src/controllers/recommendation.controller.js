const recommendationService = require(
  '../services/recommendation.service'
);

async function recommend(request, response) {
  const result = await recommendationService.recommend(
    request.validated.body,
    request.auth?.userId ?? null,
  );

  response.status(200).json(result);
}

module.exports = {
  recommend,
};