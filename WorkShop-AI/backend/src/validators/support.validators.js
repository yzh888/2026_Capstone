const { z } = require('zod');
const { idParams, paginatedQuery, uuidSchema } = require('./common.validators');

const favoriteParamsSchema = idParams('providerId');
const favoriteListQuerySchema = paginatedQuery();

const createConversationBodySchema = z
  .object({
    providerId: uuidSchema,
    serviceRequestId: uuidSchema.nullable().optional(),
    bookingId: uuidSchema.nullable().optional(),
  })
  .strict();
const conversationParamsSchema = idParams();
const conversationListQuerySchema = paginatedQuery({
  sort: z.enum(['recent', 'created']).default('recent'),
});
const messageListQuerySchema = paginatedQuery();
const createMessageBodySchema = z
  .object({ body: z.string().trim().min(1).max(5000) })
  .strict();

const bookingReviewParamsSchema = idParams('bookingId');
const providerReviewParamsSchema = idParams('providerId');
const reviewListQuerySchema = paginatedQuery();
const ratingSchema = z.number().int().min(1).max(5);
const createReviewBodySchema = z
  .object({
    overallRating: ratingSchema,
    serviceQualityRating: ratingSchema,
    communicationRating: ratingSchema,
    priceSatisfactionRating: ratingSchema,
    punctualityRating: ratingSchema,
    reviewText: z.string().trim().min(1).max(5000).nullable().optional(),
  })
  .strict();

const bookingPaymentParamsSchema = idParams('bookingId');
const createMockPaymentBodySchema = z.object({}).strict();
const paymentListQuerySchema = paginatedQuery({
  status: z.enum(['pending', 'authorized', 'succeeded', 'failed', 'refunded', 'cancelled']).optional(),
});

const notificationParamsSchema = idParams();
const paymentParamsSchema = idParams('paymentId');
const notificationListQuerySchema = paginatedQuery({
  unread: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
});

module.exports = {
  bookingPaymentParamsSchema,
  bookingReviewParamsSchema,
  conversationListQuerySchema,
  conversationParamsSchema,
  createConversationBodySchema,
  createMessageBodySchema,
  createMockPaymentBodySchema,
  createReviewBodySchema,
  favoriteListQuerySchema,
  favoriteParamsSchema,
  messageListQuerySchema,
  notificationListQuerySchema,
  notificationParamsSchema,
  paymentListQuerySchema,
  paymentParamsSchema,
  providerReviewParamsSchema,
  reviewListQuerySchema,
};
