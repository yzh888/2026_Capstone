const express = require('express');
const adminAnalyticsController = require(
  '../controllers/admin-analytics.controller',
);
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  adminAnalyticsQuerySchema,
} = require('../validators/admin-analytics.validators');

const adminAnalyticsRouter = express.Router();

adminAnalyticsRouter.use(authenticate, requireRole('admin'));

adminAnalyticsRouter.get(
  '/overview',
  validateRequest({ query: adminAnalyticsQuerySchema }),
  asyncHandler(adminAnalyticsController.getAdminAnalyticsOverview),
);

adminAnalyticsRouter.get(
  '/bookings',
  validateRequest({ query: adminAnalyticsQuerySchema }),
  asyncHandler(adminAnalyticsController.getAdminBookingTrend),
);

module.exports = { adminAnalyticsRouter };
