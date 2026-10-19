const express = require('express');
const adminServiceController = require('../controllers/admin-service.controller');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  adminServiceListQuerySchema,
  adminServiceParamsSchema,
  removeAdminServiceBodySchema,
} = require('../validators/admin-service.validators');

const adminServiceRouter = express.Router();

adminServiceRouter.use(
  authenticate,
  requireRole('admin'),
);

adminServiceRouter.get(
  '/',
  validateRequest({ query: adminServiceListQuerySchema }),
  asyncHandler(adminServiceController.listAdminServices),
);

adminServiceRouter.get(
  '/:serviceId',
  validateRequest({ params: adminServiceParamsSchema }),
  asyncHandler(adminServiceController.getAdminService),
);

adminServiceRouter.patch(
  '/:serviceId/remove',
  validateRequest({
    params: adminServiceParamsSchema,
    body: removeAdminServiceBodySchema,
  }),
  asyncHandler(adminServiceController.removeAdminService),
);

module.exports = { adminServiceRouter };
