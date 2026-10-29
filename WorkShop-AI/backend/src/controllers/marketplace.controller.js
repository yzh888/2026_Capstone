const marketplaceService = require('../services/marketplace.service');
const descriptionGeneratorService = require('../services/description-generator.service');

async function listCategories(request, response) {
  response.status(200).json(await marketplaceService.listCategories(request.validated.query));
}

async function getCategory(request, response) {
  const category = await marketplaceService.getCategory(request.validated.params.id);
  response.status(200).json({ category });
}

async function createService(request, response) {
  const service = await marketplaceService.createService(request.auth.userId, request.validated.body);
  response.status(201).json({ service });
}

async function generateServiceDescription(request, response) {
  const draft = await descriptionGeneratorService.generateDescription(request.validated.body);
  response.status(200).json({ draft });
}

async function listServices(request, response) {
  response.status(200).json(await marketplaceService.listServices(
    request.validated.query,
    request.auth,
  ));
}

async function getService(request, response) {
  const service = await marketplaceService.getService(request.validated.params.id, request.auth);
  response.status(200).json({ service });
}

async function updateService(request, response) {
  const service = await marketplaceService.updateService(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
    request.validated.body,
  );
  response.status(200).json({ service });
}

async function deactivateService(request, response) {
  const service = await marketplaceService.deactivateService(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
  );
  response.status(200).json({ service });
}

async function createLocation(request, response) {
  const location = await marketplaceService.createLocation(
    request.validated.body,
    request.auth.roles,
  );
  response.status(201).json({ location });
}

async function resolveLocationSelection(
  request,
  response,
) {
  const result =
    await marketplaceService
      .resolveLocationSelection(
        request.auth.userId,
        request.validated.body
          .selectionToken,
      );

  response
    .status(result.created ? 201 : 200)
    .json({
      location: result.location,
      created: result.created,
    });
}

async function listLocations(request, response) {
  response.status(200).json(await marketplaceService.listLocations(request.validated.query));
}

async function getLocation(request, response) {
  const location = await marketplaceService.getLocation(request.validated.params.id);
  response.status(200).json({ location });
}

async function updateLocation(request, response) {
  const location = await marketplaceService.updateLocation(
    request.validated.params.id,
    request.validated.body,
  );
  response.status(200).json({ location });
}

async function createServiceArea(request, response) {
  const serviceArea = await marketplaceService.createServiceArea(
    request.validated.params.providerId,
    request.auth.userId,
    request.auth.roles,
    request.validated.body,
  );
  response.status(201).json({ serviceArea });
}

async function listServiceAreas(request, response) {
  response.status(200).json(await marketplaceService.listServiceAreas(
    request.validated.params.providerId,
    request.validated.query,
  ));
}

async function updateServiceArea(request, response) {
  const serviceArea = await marketplaceService.updateServiceArea(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
    request.validated.body,
  );
  response.status(200).json({ serviceArea });
}

async function deleteServiceArea(request, response) {
  await marketplaceService.deleteServiceArea(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
  );
  response.status(200).json({ message: 'Service area removed.' });
}

async function createAvailability(request, response) {
  const availability = await marketplaceService.createAvailability(
    request.validated.params.providerId,
    request.auth.userId,
    request.auth.roles,
    request.validated.body,
  );
  response.status(201).json({ availability });
}

async function listAvailability(request, response) {
  response.status(200).json(await marketplaceService.listAvailability(
    request.validated.params.providerId,
    request.validated.query,
  ));
}

async function updateAvailability(request, response) {
  const availability = await marketplaceService.updateAvailability(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
    request.validated.body,
  );
  response.status(200).json({ availability });
}

async function deleteAvailability(request, response) {
  await marketplaceService.deleteAvailability(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
  );
  response.status(200).json({ message: 'Availability window removed.' });
}

module.exports = {
  createAvailability,
  createLocation,
  createService,
  createServiceArea,
  deactivateService,
  deleteAvailability,
  deleteServiceArea,
  getCategory,
  getLocation,
  getService,
  generateServiceDescription,
  listAvailability,
  listCategories,
  listLocations,
  listServiceAreas,
  listServices,
  resolveLocationSelection,
  updateAvailability,
  updateLocation,
  updateService,
  updateServiceArea,
};
