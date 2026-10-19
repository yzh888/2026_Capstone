const express = require('express');
const feedbackController = require('../controllers/feedback.controller');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  adminFeedbackListQuerySchema,
  adminFeedbackParamsSchema,
  createFeedbackBodySchema,
  feedbackListQuerySchema,
  updateAdminFeedbackBodySchema,
} = require('../validators/feedback.validators');

const feedbackRouter = express.Router();

feedbackRouter.use(authenticate, requireRole('customer', 'provider'));

feedbackRouter.post(
  '/',
  validateRequest({ body: createFeedbackBodySchema }),
  asyncHandler(feedbackController.createFeedback),
);

feedbackRouter.get(
  '/me',
  validateRequest({ query: feedbackListQuerySchema }),
  asyncHandler(feedbackController.listMyFeedback),
);

const adminFeedbackRouter = express.Router();

adminFeedbackRouter.use(authenticate, requireRole('admin'));

adminFeedbackRouter.get(
  '/',
  validateRequest({ query: adminFeedbackListQuerySchema }),
  asyncHandler(feedbackController.listAdminFeedback),
);

adminFeedbackRouter.patch(
  '/:feedbackId',
  validateRequest({
    params: adminFeedbackParamsSchema,
    body: updateAdminFeedbackBodySchema,
  }),
  asyncHandler(feedbackController.updateAdminFeedback),
);

module.exports = { adminFeedbackRouter, feedbackRouter };
