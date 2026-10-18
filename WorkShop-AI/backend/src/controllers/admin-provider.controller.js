const adminProviderService = require('../services/admin-provider.service');

async function listAdminProviders(request, response) {
  const result = await adminProviderService.listAdminProviders(
    request.auth.userId,
    request.validated.query,
  );

  response.status(200).json(result);
}

async function getAdminProvider(request, response) {
  const provider = await adminProviderService.getAdminProvider(
    request.auth.userId,
    request.validated.params.providerId,
  );

  response.status(200).json({ provider });
}

async function updateAdminProviderStatus(request, response) {
  const provider = await adminProviderService.updateAdminProviderStatus(
    request.auth.userId,
    request.validated.params.providerId,
    request.validated.body,
  );

  response.status(200).json({ provider });
}

module.exports = {
  getAdminProvider,
  listAdminProviders,
  updateAdminProviderStatus,
};