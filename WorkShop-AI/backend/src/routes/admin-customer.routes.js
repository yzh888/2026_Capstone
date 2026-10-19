const express = require('express');
const adminCustomerController = require(
  '../controllers/admin-customer.controller',
);
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  adminCustomerListQuerySchema,
  adminCustomerParamsSchema,
  updateAdminCustomerStatusBodySchema,
} = require('../validators/admin-customer.validators');

const adminCustomerRouter = express.Router();

adminCustomerRouter.use(
  authenticate,
  requireRole('admin'),
);

adminCustomerRouter.get(
  '/',
  validateRequest({
    query: adminCustomerListQuerySchema,
  }),
  asyncHandler(adminCustomerController.listAdminCustomers),
);

adminCustomerRouter.get(
  '/:customerId',
  validateRequest({
    params: adminCustomerParamsSchema,
  }),
  asyncHandler(adminCustomerController.getAdminCustomer),
);

adminCustomerRouter.patch(
  '/:customerId/status',
  validateRequest({
    params: adminCustomerParamsSchema,
    body: updateAdminCustomerStatusBodySchema,
  }),
  asyncHandler(adminCustomerController.updateAdminCustomerStatus),
);

module.exports = { adminCustomerRouter };