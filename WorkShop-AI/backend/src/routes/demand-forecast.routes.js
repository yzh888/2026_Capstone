const express = require('express');
const { z } = require('zod');
const controller = require('../controllers/demand-forecast.controller');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');

const demandForecastRouter = express.Router();
demandForecastRouter.use(authenticate, requireRole('provider', 'admin'));
demandForecastRouter.get('/catalogue', asyncHandler(controller.catalogue));
demandForecastRouter.get(
  '/',
  validateRequest({
    query: z.object({
      category: z.string().trim().min(1).max(80),
      region: z.string().trim().min(1).max(120).optional(),
      days: z.coerce.number().int().min(1).max(30).default(7),
    }).strict(),
  }),
  asyncHandler(controller.forecast),
);

module.exports = { demandForecastRouter };
