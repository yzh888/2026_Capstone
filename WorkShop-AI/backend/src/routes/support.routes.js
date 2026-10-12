const express = require('express');
const supportController = require('../controllers/support.controller');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  bookingPaymentParamsSchema,
  bookingReviewParamsSchema,
  conversationListQuerySchema,
  conversationParamsSchema,
  createConversationBodySchema,
  createMessageBodySchema,
  createMockPaymentBodySchema,
  paymentParamsSchema,
  createReviewBodySchema,
  favoriteListQuerySchema,
  favoriteParamsSchema,
  messageListQuerySchema,
  notificationListQuerySchema,
  notificationParamsSchema,
  paymentListQuerySchema,
  providerReviewParamsSchema,
  reviewListQuerySchema,
} = require('../validators/support.validators');

const favoriteRouter = express.Router();
favoriteRouter.use(authenticate, requireRole('customer'));
favoriteRouter.post(
  '/:providerId',
  validateRequest({ params: favoriteParamsSchema }),
  asyncHandler(supportController.createFavorite),
);
favoriteRouter.get(
  '/',
  validateRequest({ query: favoriteListQuerySchema }),
  asyncHandler(supportController.listFavorites),
);
favoriteRouter.delete(
  '/:providerId',
  validateRequest({ params: favoriteParamsSchema }),
  asyncHandler(supportController.deleteFavorite),
);

const conversationRouter = express.Router();
conversationRouter.use(authenticate);
conversationRouter.post(
  '/',
  requireRole('customer'),
  validateRequest({ body: createConversationBodySchema }),
  asyncHandler(supportController.createConversation),
);
conversationRouter.get(
  '/',
  validateRequest({ query: conversationListQuerySchema }),
  asyncHandler(supportController.listConversations),
);
conversationRouter.get(
  '/:id/messages',
  validateRequest({ params: conversationParamsSchema, query: messageListQuerySchema }),
  asyncHandler(supportController.listMessages),
);
conversationRouter.post(
  '/:id/messages',
  validateRequest({ params: conversationParamsSchema, body: createMessageBodySchema }),
  asyncHandler(supportController.createMessage),
);

const bookingSupportRouter = express.Router();
bookingSupportRouter.post(
  '/:bookingId/reviews',
  authenticate,
  requireRole('customer'),
  validateRequest({ params: bookingReviewParamsSchema, body: createReviewBodySchema }),
  asyncHandler(supportController.createReview),
);
// Read the review of one booking. Open to the booking's customer, the
// booking's provider and admins; the service layer enforces that.
bookingSupportRouter.get(
  '/:bookingId/reviews',
  authenticate,
  validateRequest({ params: bookingReviewParamsSchema }),
  asyncHandler(supportController.getBookingReview),
);
bookingSupportRouter.post(
  '/:bookingId/payments',
  authenticate,
  requireRole('customer'),
  validateRequest({ params: bookingPaymentParamsSchema, body: createMockPaymentBodySchema }),
  asyncHandler(supportController.createMockPayment),
);

const providerSupportRouter = express.Router();
providerSupportRouter.get(
  '/:providerId/reviews',
  validateRequest({ params: providerReviewParamsSchema, query: reviewListQuerySchema }),
  asyncHandler(supportController.listProviderReviews),
);
// Public, like the review list: five-dimension averages, star distribution
// and review count, computed live from the reviews table.
providerSupportRouter.get(
  '/:providerId/rating-summary',
  validateRequest({ params: providerReviewParamsSchema }),
  asyncHandler(supportController.getProviderRatingSummary),
);

const paymentRouter = express.Router();
paymentRouter.get(
  '/',
  authenticate,
  validateRequest({ query: paymentListQuerySchema }),
  asyncHandler(supportController.listPayments),
);
paymentRouter.post(
  '/:paymentId/confirm',
  authenticate,
  validateRequest({ params: paymentParamsSchema }),
  asyncHandler(supportController.confirmMockPayment),
);

const notificationRouter = express.Router();
notificationRouter.use(authenticate);
notificationRouter.get(
  '/',
  validateRequest({ query: notificationListQuerySchema }),
  asyncHandler(supportController.listNotifications),
);
notificationRouter.patch(
  '/:id/read',
  validateRequest({ params: notificationParamsSchema }),
  asyncHandler(supportController.markNotificationRead),
);

module.exports = {
  bookingSupportRouter,
  conversationRouter,
  favoriteRouter,
  notificationRouter,
  paymentRouter,
  providerSupportRouter,
};
