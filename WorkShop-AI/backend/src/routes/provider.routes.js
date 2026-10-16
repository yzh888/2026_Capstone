const express = require('express');
const providerController = require('../controllers/provider.controller');
const trustScoreController = require('../controllers/trust-score.controller');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  createProviderBodySchema,
  providerListQuerySchema,
  providerParamsSchema,
  putProviderBusinessDetailsBodySchema,
  updateProviderBodySchema,
} = require('../validators/provider.validators');
const { uploadTo } = require('../middleware/upload');

const providerRouter = express.Router();

providerRouter.post(
  '/',
  authenticate,
  validateRequest({ body: createProviderBodySchema }),
  asyncHandler(providerController.createProvider),
);

providerRouter.get(
  '/',
  validateRequest({ query: providerListQuerySchema }),
  asyncHandler(providerController.listProviders),
);

providerRouter.get(
  '/me',
  authenticate,
  requireRole('provider'),
  asyncHandler(providerController.getCurrentProvider),
);

providerRouter.patch(
  '/me',
  authenticate,
  requireRole('provider'),
  validateRequest({ body: updateProviderBodySchema }),
  asyncHandler(providerController.updateCurrentProvider),
);

providerRouter.get(
  '/me/business-details',
  authenticate,
  requireRole('provider'),
  asyncHandler(providerController.getCurrentProviderBusinessDetails),
);

providerRouter.put(
  '/me/business-details',
  authenticate,
  requireRole('provider'),
  validateRequest({ body: putProviderBusinessDetailsBodySchema }),
  asyncHandler(providerController.putCurrentProviderBusinessDetails),
);

providerRouter.put(
  '/:id/avatar',
  authenticate,
  requireRole('provider', 'admin'),
  uploadTo('avatar'),
  validateRequest({ params: providerParamsSchema }),
  asyncHandler(providerController.replaceProviderAvatar),
);

providerRouter.delete(
  '/:id/avatar',
  authenticate,
  requireRole('provider', 'admin'),
  validateRequest({ params: providerParamsSchema }),
  asyncHandler(providerController.removeProviderAvatar),
);

providerRouter.get(
  '/:id/trust-score',
  validateRequest({ params: providerParamsSchema }),
  asyncHandler(trustScoreController.getProviderTrustScore),
);

providerRouter.get(
  '/:id',
  validateRequest({ params: providerParamsSchema }),
  asyncHandler(providerController.getProvider),
);

providerRouter.patch(
  '/:id',
  authenticate,
  requireRole('provider', 'admin'),
  validateRequest({
    params: providerParamsSchema,
    body: updateProviderBodySchema,
  }),
  asyncHandler(providerController.updateProvider),
);

module.exports = { providerRouter };