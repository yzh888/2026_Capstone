const express = require('express');
const providerController = require('../controllers/provider.controller');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  createProviderBodySchema,
  providerParamsSchema,
  updateProviderBodySchema,
} = require('../validators/provider.validators');

const providerRouter = express.Router();

providerRouter.post(
  '/',
  authenticate,
  validateRequest({ body: createProviderBodySchema }),
  asyncHandler(providerController.createProvider),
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
  validateRequest({ params: providerParamsSchema, body: updateProviderBodySchema }),
  asyncHandler(providerController.updateProvider),
);

module.exports = { providerRouter };

