const express = require('express');
const adminProviderController = require(
  '../controllers/admin-provider.controller',
);
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  adminProviderListQuerySchema,
  adminProviderParamsSchema,
  updateAdminProviderStatusBodySchema,
} = require('../validators/admin-provider.validators');

const adminProviderRouter = express.Router();

adminProviderRouter.use(
  authenticate,
  requireRole('admin'),
);

adminProviderRouter.get(
  '/',
  validateRequest({
    query: adminProviderListQuerySchema,
  }),
  asyncHandler(adminProviderController.listAdminProviders),
);

adminProviderRouter.get(
  '/:providerId',
  validateRequest({
    params: adminProviderParamsSchema,
  }),
  asyncHandler(adminProviderController.getAdminProvider),
);

adminProviderRouter.patch(
  '/:providerId/status',
  validateRequest({
    params: adminProviderParamsSchema,
    body: updateAdminProviderStatusBodySchema,
  }),
  asyncHandler(adminProviderController.updateAdminProviderStatus),
);

module.exports = { adminProviderRouter };