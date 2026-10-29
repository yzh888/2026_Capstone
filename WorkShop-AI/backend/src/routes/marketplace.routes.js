const express = require('express');
const marketplaceController = require('../controllers/marketplace.controller');
const { authenticate, optionalAuthenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  availabilityListQuerySchema,
  availabilityParamsSchema,
  categoryListQuerySchema,
  categoryParamsSchema,
  createAvailabilityBodySchema,
  createLocationBodySchema,
  createServiceAreaBodySchema,
  createServiceBodySchema,
  generateServiceDescriptionBodySchema,
  locationListQuerySchema,
  locationParamsSchema,
  resolveLocationSelectionBodySchema,
  providerIdParamsSchema,
  serviceAreaListQuerySchema,
  serviceAreaParamsSchema,
  serviceListQuerySchema,
  serviceParamsSchema,
  updateAvailabilityBodySchema,
  updateLocationBodySchema,
  updateServiceAreaBodySchema,
  updateServiceBodySchema,
} = require('../validators/marketplace.validators');

const categoryRouter = express.Router();
categoryRouter.get(
  '/',
  validateRequest({ query: categoryListQuerySchema }),
  asyncHandler(marketplaceController.listCategories),
);
categoryRouter.get(
  '/:id',
  validateRequest({ params: categoryParamsSchema }),
  asyncHandler(marketplaceController.getCategory),
);

const serviceRouter = express.Router();
serviceRouter.post(
  '/generate-description',
  authenticate,
  requireRole('provider'),
  validateRequest({ body: generateServiceDescriptionBodySchema }),
  asyncHandler(marketplaceController.generateServiceDescription),
);
serviceRouter.post(
  '/',
  authenticate,
  requireRole('provider'),
  validateRequest({ body: createServiceBodySchema }),
  asyncHandler(marketplaceController.createService),
);
serviceRouter.get(
  '/',
  optionalAuthenticate,
  validateRequest({ query: serviceListQuerySchema }),
  asyncHandler(marketplaceController.listServices),
);
serviceRouter.get(
  '/:id',
  optionalAuthenticate,
  validateRequest({ params: serviceParamsSchema }),
  asyncHandler(marketplaceController.getService),
);
serviceRouter.patch(
  '/:id',
  authenticate,
  requireRole('provider', 'admin'),
  validateRequest({ params: serviceParamsSchema, body: updateServiceBodySchema }),
  asyncHandler(marketplaceController.updateService),
);
serviceRouter.delete(
  '/:id',
  authenticate,
  requireRole('provider', 'admin'),
  validateRequest({ params: serviceParamsSchema }),
  asyncHandler(marketplaceController.deactivateService),
);

const locationRouter = express.Router();
locationRouter.post(
  '/',
  authenticate,
  requireRole(
    'provider',
    'admin',
  ),
  validateRequest({
    body: createLocationBodySchema,
  }),
  asyncHandler(
    marketplaceController.createLocation,
  ),
);
locationRouter.post(
  '/resolve',
  authenticate,
  requireRole('customer'),
  validateRequest({
    body:
      resolveLocationSelectionBodySchema,
  }),
  asyncHandler(
    marketplaceController
      .resolveLocationSelection,
  ),
);
locationRouter.get(
  '/',
  validateRequest({ query: locationListQuerySchema }),
  asyncHandler(marketplaceController.listLocations),
);
locationRouter.get(
  '/:id',
  validateRequest({ params: locationParamsSchema }),
  asyncHandler(marketplaceController.getLocation),
);
locationRouter.patch(
  '/:id',
  authenticate,
  requireRole('admin'),
  validateRequest({ params: locationParamsSchema, body: updateLocationBodySchema }),
  asyncHandler(marketplaceController.updateLocation),
);

const providerMarketplaceRouter = express.Router();
providerMarketplaceRouter.post(
  '/:providerId/service-areas',
  authenticate,
  requireRole('provider', 'admin'),
  validateRequest({ params: providerIdParamsSchema, body: createServiceAreaBodySchema }),
  asyncHandler(marketplaceController.createServiceArea),
);
providerMarketplaceRouter.get(
  '/:providerId/service-areas',
  validateRequest({ params: providerIdParamsSchema, query: serviceAreaListQuerySchema }),
  asyncHandler(marketplaceController.listServiceAreas),
);
providerMarketplaceRouter.post(
  '/:providerId/availability',
  authenticate,
  requireRole('provider', 'admin'),
  validateRequest({ params: providerIdParamsSchema, body: createAvailabilityBodySchema }),
  asyncHandler(marketplaceController.createAvailability),
);
providerMarketplaceRouter.get(
  '/:providerId/availability',
  validateRequest({ params: providerIdParamsSchema, query: availabilityListQuerySchema }),
  asyncHandler(marketplaceController.listAvailability),
);

const serviceAreaRouter = express.Router();
serviceAreaRouter.patch(
  '/:id',
  authenticate,
  requireRole('provider', 'admin'),
  validateRequest({ params: serviceAreaParamsSchema, body: updateServiceAreaBodySchema }),
  asyncHandler(marketplaceController.updateServiceArea),
);
serviceAreaRouter.delete(
  '/:id',
  authenticate,
  requireRole('provider', 'admin'),
  validateRequest({ params: serviceAreaParamsSchema }),
  asyncHandler(marketplaceController.deleteServiceArea),
);

const availabilityRouter = express.Router();
availabilityRouter.patch(
  '/:id',
  authenticate,
  requireRole('provider', 'admin'),
  validateRequest({ params: availabilityParamsSchema, body: updateAvailabilityBodySchema }),
  asyncHandler(marketplaceController.updateAvailability),
);
availabilityRouter.delete(
  '/:id',
  authenticate,
  requireRole('provider', 'admin'),
  validateRequest({ params: availabilityParamsSchema }),
  asyncHandler(marketplaceController.deleteAvailability),
);

module.exports = {
  availabilityRouter,
  categoryRouter,
  locationRouter,
  providerMarketplaceRouter,
  serviceAreaRouter,
  serviceRouter,
};
