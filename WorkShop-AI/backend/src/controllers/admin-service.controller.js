const adminServiceService = require('../services/admin-service.service');

async function listAdminServices(request, response) {
  const result = await adminServiceService.listAdminServices(
    request.auth.userId,
    request.validated.query,
  );

  response.status(200).json(result);
}

async function getAdminService(request, response) {
  const service = await adminServiceService.getAdminService(
    request.auth.userId,
    request.validated.params.serviceId,
  );

  response.status(200).json({ service });
}

async function removeAdminService(request, response) {
  const service = await adminServiceService.removeAdminService(
    request.auth.userId,
    request.validated.params.serviceId,
    request.validated.body,
  );

  response.status(200).json({ service });
}

module.exports = {
  getAdminService,
  listAdminServices,
  removeAdminService,
};
