const express = require('express');
const adminCategoryController = require('../controllers/admin-category.controller');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  adminCategoryListQuerySchema,
  adminCategoryParamsSchema,
  createAdminCategoryBodySchema,
  updateAdminCategoryBodySchema,
} = require('../validators/admin-category.validators');

const adminCategoryRouter = express.Router();

adminCategoryRouter.use(
  authenticate,
  requireRole('admin'),
);

adminCategoryRouter.get(
  '/',
  validateRequest({ query: adminCategoryListQuerySchema }),
  asyncHandler(adminCategoryController.listAdminCategories),
);

adminCategoryRouter.post(
  '/',
  validateRequest({ body: createAdminCategoryBodySchema }),
  asyncHandler(adminCategoryController.createAdminCategory),
);

adminCategoryRouter.get(
  '/:categoryId',
  validateRequest({ params: adminCategoryParamsSchema }),
  asyncHandler(adminCategoryController.getAdminCategory),
);

adminCategoryRouter.patch(
  '/:categoryId',
  validateRequest({
    params: adminCategoryParamsSchema,
    body: updateAdminCategoryBodySchema,
  }),
  asyncHandler(adminCategoryController.updateAdminCategory),
);

module.exports = { adminCategoryRouter };
