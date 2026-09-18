const providerAlternativeService = require('../services/provider-alternative.service');

async function listAlternatives(request, response) {
  const result = await providerAlternativeService.listAlternatives(
    request.validated.params.providerId,
    request.validated.query,
  );

  response.status(200).json(result);
}

module.exports = { listAlternatives };
