const express = require('express');
const providerAlternativeController = require('../controllers/provider-alternative.controller');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  alternativeProviderParamsSchema,
  alternativeProviderQuerySchema,
} = require('../validators/provider-alternative.validators');

const providerAlternativeRouter = express.Router();

// Public and read-only, exactly like /api/v1/search: it returns the same public
// service and provider fields, and it never creates or changes a service
// request, quote, booking, message or attachment. There is nothing
// caller-specific to gate, so no token is required.
providerAlternativeRouter.get(
  '/:providerId/alternatives',
  validateRequest({
    params: alternativeProviderParamsSchema,
    query: alternativeProviderQuerySchema,
  }),
  asyncHandler(providerAlternativeController.listAlternatives),
);

module.exports = { providerAlternativeRouter };
