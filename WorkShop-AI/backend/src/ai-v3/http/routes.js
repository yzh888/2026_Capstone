const express = require('express');
const { authenticate } = require('../../middleware/authenticate');
const { requireRole } = require('../../middleware/require-role');
const { asyncHandler } = require('../../utils/async-handler');
const { AppError } = require('../../utils/app-error');
const { createController } = require('./controller');
const { parseInput, emptyBodySchema } = require('../schemas/api.schemas');

function createRouter(service) {
  const router = express.Router();
  const controller = createController(service);
  router.use(authenticate, requireRole('customer'));
  router.get('/pricing-capabilities', asyncHandler(async(request,response)=>response.json(service.pricingCapabilities
    ?await service.pricingCapabilities(request.auth.userId)
    :{enabled:service.pricingDevelopmentEnabled===true,response_version:'pricing-product-v1',environment:'synthetic_development_only'})));
  router.post('/conversations', asyncHandler(controller.create));
  router.get('/conversations/:id', asyncHandler(controller.get));
  router.delete('/conversations/:id', asyncHandler(async (request, response) => {
    parseInput(emptyBodySchema, request.body || {});
    await controller.remove(request, response);
  }));
  router.post('/conversations/:id/messages', asyncHandler(controller.submit));
  // V3 errors stay structured; unexpected driver/schema errors never leak or log SQL.
  router.use((error, _request, response, _next) => {
    if (!(error instanceof AppError)) {
      return response.status(503).json({ error: { code: 'AI_V3_UNAVAILABLE', message: 'AI conversations are unavailable.' } });
    }
    return response.status(error.statusCode).json({
      error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) },
    });
  });
  return router;
}

module.exports = { createRouter };
