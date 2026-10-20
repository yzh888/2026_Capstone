const express = require('express');
const adminFinancialController = require('../controllers/admin-financial.controller');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const { adminFinancialQuerySchema } = require('../validators/admin-financial.validators');

const adminFinancialRouter = express.Router();

adminFinancialRouter.use(authenticate, requireRole('admin'));

adminFinancialRouter.get(
  '/summary',
  validateRequest({ query: adminFinancialQuerySchema }),
  asyncHandler(adminFinancialController.getAdminFinancialSummary),
);

adminFinancialRouter.get(
  '/trend',
  validateRequest({ query: adminFinancialQuerySchema }),
  asyncHandler(adminFinancialController.getAdminFinancialTrend),
);

module.exports = { adminFinancialRouter };
