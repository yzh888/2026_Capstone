const providerService = require('../services/provider.service');

async function createProvider(request, response) {
  const provider = await providerService.createProviderProfile(
    request.auth.userId,
    request.validated.body,
  );
  response.status(201).json({ provider });
}

async function getProvider(request, response) {
  const provider = await providerService.getProviderProfile(
    request.validated.params.id,
  );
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

async function listProviders(request, response) {
  response
    .status(200)
    .json(await providerService.listProviderProfiles(request.validated.query));
}

async function getCurrentProvider(request, response) {
  const provider = await providerService.getCurrentProviderProfile(
    request.auth.userId,
  );

  response.status(200).json({ provider });
}

async function updateCurrentProvider(request, response) {
  const provider = await providerService.updateCurrentProviderProfile(
    request.auth.userId,
    request.validated.body,
  );

  response.status(200).json({ provider });
}

async function getCurrentProviderBusinessDetails(request, response) {
  const businessDetails =
    await providerService.getCurrentProviderBusinessDetails(
      request.auth.userId,
    );

  response.status(200).json({ businessDetails });
}

async function putCurrentProviderBusinessDetails(request, response) {
  const businessDetails =
    await providerService.putCurrentProviderBusinessDetails(
      request.auth.userId,
      request.validated.body,
    );

  response.status(200).json({ businessDetails });
}

async function replaceProviderAvatar(request, response) {
  const provider = await providerService.replaceProviderAvatar(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
    request.file,
  );

  response.status(200).json({ provider });
}

async function removeProviderAvatar(request, response) {
  const provider = await providerService.removeProviderAvatar(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
  );

  response.status(200).json({ provider });
}

module.exports = {
  createProvider,
  getCurrentProvider,
  getCurrentProviderBusinessDetails,
  getProvider,
  listProviders,
  putCurrentProviderBusinessDetails,
  removeProviderAvatar,
  replaceProviderAvatar,
  updateCurrentProvider,
  updateProvider,
};