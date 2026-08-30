const providerService = require('../services/provider.service');

async function createProvider(request, response) {
  const provider = await providerService.createProviderProfile(
    request.auth.userId,
    request.validated.body,
  );
  response.status(201).json({ provider });
}

async function getProvider(request, response) {
  const provider = await providerService.getProviderProfile(request.validated.params.id);
  response.status(200).json({ provider });
}

async function updateProvider(request, response) {
  const provider = await providerService.updateProviderProfile(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
    request.validated.body,
  );
  response.status(200).json({ provider });
}

module.exports = { createProvider, getProvider, updateProvider };

