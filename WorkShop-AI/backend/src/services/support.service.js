const { withTransaction } = require('../config/database');
const providerRepository = require('../repositories/provider.repository');
const supportRepository = require('../repositories/support.repository');
const workflowRepository = require('../repositories/workflow.repository');
const { AppError } = require('../utils/app-error');
const { paginationMeta } = require('../validators/common.validators');
const { recordInteraction } = require('./interaction.service');
const { publishMessageCreated } = require('../realtime/publisher');
const { notifyUsers, NOTIFICATION_TYPES } = require('./notification.service');
const { enqueueReviewAnalysis } = require('./review-analysis.service');

async function createFavorite(userId, providerId) {
  const provider = await providerRepository.findProviderById(providerId);
  if (!provider) throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider profile was not found.');
  try {
    const favorite = await supportRepository.createFavorite(userId, providerId);
    await recordInteraction({ userId, type: 'favorite_provider', providerId });
    return favorite;
  } catch (error) {
    if (error?.code === '23505' && error.constraint === 'favorites_customer_provider_unique') {
      throw new AppError(409, 'FAVORITE_EXISTS', 'Provider is already in your favorites.');
    }
    throw error;
  }
}

async function listFavorites(userId, query) {
  const result = await supportRepository.listFavorites(userId, query);
  return { favorites: result.items, pagination: paginationMeta(query, result.total) };
}

async function deleteFavorite(userId, providerId) {
  const deleted = await supportRepository.deleteFavorite(userId, providerId);
  if (!deleted) throw new AppError(404, 'FAVORITE_NOT_FOUND', 'Favorite was not found.');
}

async function providerForUser(userId, roles, client) {
  return roles.includes('provider')
    ? providerRepository.findProviderByUserId(userId, client)
    : null;
}

async function createConversation(userId, conversationInput) {
  return withTransaction(async (client) => {
    const provider = await providerRepository.findProviderById(conversationInput.providerId, client);

    if (!provider) {
      throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider profile was not found.');
    }

    if (conversationInput.serviceRequestId) {
      const serviceRequest = await workflowRepository.findServiceRequestById(conversationInput.serviceRequestId, client, true);

      if (!serviceRequest || serviceRequest.customerId !== userId) {
        throw new AppError(403, 'FORBIDDEN', 'The linked service request is not yours.');
      }

      if (serviceRequest.providerId && serviceRequest.providerId !== conversationInput.providerId) {
        throw new AppError(400, 'REQUEST_PROVIDER_MISMATCH', 'Conversation provider must match the service request provider.');
      }
    }

    if (conversationInput.bookingId) {
      const booking = await workflowRepository.findBookingById(conversationInput.bookingId, client,);

      if (!booking || booking.customerId !== userId || booking.providerId !== conversationInput.providerId) {
        throw new AppError(403, 'FORBIDDEN', 'The linked booking does not match these participants.');
      }
    }

    if (conversationInput.serviceRequestId) {
      const result = await supportRepository.findOrCreateRequestConversation(
        userId,
        conversationInput,
        client,
      );

      return {
        conversation: result.conversation,
        replayed: !result.created,
      };
    }

    const conversation =
      await supportRepository.createConversation(
        userId,
        conversationInput,
        client,
      );

    return {
      conversation,
      replayed: false,
    };
  });
}

async function conversationScope(userId, roles) {
  const provider = await providerForUser(userId, roles);
  return { customerId: userId, providerId: provider?.id };
}

async function listConversations(userId, roles, query) {
  const result = await supportRepository.listConversations(
    await conversationScope(userId, roles),
    query,
  );
  return { conversations: result.items, pagination: paginationMeta(query, result.total) };
}

async function authorizeConversation(id, userId, roles) {
  const conversation = await supportRepository.findConversationById(id);
  if (!conversation) throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation was not found.');
  const provider = await providerForUser(userId, roles);
  const isParticipant = conversation.customerId === userId || conversation.providerId === provider?.id;
  if (!isParticipant && !roles.includes('admin')) {
    throw new AppError(403, 'FORBIDDEN', 'You are not a participant in this conversation.');
  }
  return { conversation, isParticipant, provider };
}

async function listMessages(id, userId, roles, query) {
  await authorizeConversation(id, userId, roles);
  const result = await supportRepository.listMessages(id, query);
  return { messages: result.items, pagination: paginationMeta(query, result.total) };
}

async function createMessage(id, userId, roles, body) {
  const { conversation, isParticipant } = await authorizeConversation(id, userId, roles);
  if (!isParticipant) {
    throw new AppError(403, 'FORBIDDEN', 'Only conversation participants can send messages.');
  }
  const result = await withTransaction(async (client) => {
    const message = await supportRepository.createMessage(id, userId, body, client);
    const provider = await providerRepository.findProviderById(conversation.providerId, client);
    const recipientId = conversation.customerId === userId ? provider.userId : conversation.customerId;
    await supportRepository.createNotification(recipientId, {
      type: 'message_received',
      title: 'New message',
      body: 'You received a new marketplace message.',
      metadata: { conversationId: id, messageId: message.id },
    }, client);
    return { message, recipientId };
  });

  // Live delivery starts only after the transaction has committed. The id
  // comes from the stored row so the event uses the canonical lowercase form
  // even when the request path spelled it differently.
  publishMessageCreated({
    conversationId: result.message.conversationId,
    message: result.message,
    recipientUserId: result.recipientId,
  });

  return result.message;
}

/**
 * POST /bookings/:bookingId/reviews
 * The review row and its AI analysis task are written in one transaction, as
 * review-analysis.service.js requires: if the task insert fails, the review is
 * rolled back too. With review analysis disabled, enqueueReviewAnalysis returns
 * 'disabled' and writes nothing. Reviews without text get a 'skipped' task.
 * The AI call itself happens later in the worker, so creating a review never
 * waits on the AI service.
 */
async function createReview(bookingId, userId, review) {
  const booking = await workflowRepository.findBookingById(bookingId);
  if (!booking) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking was not found.');
  if (booking.customerId !== userId) {
    throw new AppError(403, 'FORBIDDEN', 'Only the booking customer can review this provider.');
  }
  if (booking.status !== 'completed') {
    throw new AppError(409, 'BOOKING_NOT_COMPLETED', 'Only completed bookings may be reviewed.');
  }

  let created;
  try {
    created = await withTransaction(async (client) => {
      const saved = await supportRepository.createReview(booking, review, client);
      await enqueueReviewAnalysis(saved.id, client);
      return saved;
    });
  } catch (error) {
    if (error?.code === '23505' && error.constraint === 'reviews_booking_unique') {
      throw new AppError(409, 'REVIEW_EXISTS', 'This booking already has a review.');
    }
    throw error;
  }

  // Recorded after the commit, same as before this change.
  await recordInteraction({
    userId,
    type: 'review',
    providerId: booking.providerId,
    serviceId: booking.serviceId,
    requestId: booking.serviceRequestId,
  });
  return created;
}

async function listProviderReviews(providerId, query) {
  const provider = await providerRepository.findProviderById(providerId);
  if (!provider) throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider profile was not found.');
  const result = await supportRepository.listProviderReviews(providerId, query);
  return { reviews: result.items, pagination: paginationMeta(query, result.total) };
}

/**
 * GET /bookings/:bookingId/reviews
 * Visible to the booking's customer, the booking's provider and admins.
 * 404 REVIEW_NOT_FOUND when the booking exists but has not been reviewed yet,
 * so the frontend can show a "Leave a review" button instead.
 */
async function getBookingReview(bookingId, userId, roles) {
  const booking = await workflowRepository.findBookingById(bookingId);
  if (!booking) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking was not found.');

  const isCustomer = booking.customerId === userId;
  const provider = isCustomer ? null : await providerForUser(userId, roles);
  const isProvider = Boolean(provider) && provider.id === booking.providerId;
  if (!isCustomer && !isProvider && !roles.includes('admin')) {
    throw new AppError(403, 'FORBIDDEN', 'Only the booking participants can view this review.');
  }

  const review = await supportRepository.findReviewByBookingId(bookingId);
  if (!review) throw new AppError(404, 'REVIEW_NOT_FOUND', 'This booking has not been reviewed yet.');
  return review;
}

/**
 * GET /providers/:providerId/rating-summary
 * Public. Averages are computed live from the reviews table, so they never
 * drift from the review list. A provider with no reviews gets reviewCount 0
 * and null averages rather than 0, so the UI can show "No reviews yet".
 */
async function getProviderRatingSummary(providerId) {
  const provider = await providerRepository.findProviderById(providerId);
  if (!provider) throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider profile was not found.');
  return supportRepository.getProviderRatingSummary(providerId);
}

async function createMockPayment(bookingId, userId) {
  const booking = await workflowRepository.findBookingById(bookingId);
  if (!booking) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking was not found.');
  if (booking.customerId !== userId) {
    throw new AppError(403, 'FORBIDDEN', 'Only the booking customer can create a payment record.');
  }
  if (booking.status === 'cancelled') {
    throw new AppError(409, 'BOOKING_CANCELLED', 'A cancelled booking cannot have a new payment record.');
  }
  return supportRepository.createMockPayment(booking, userId);
}

/**
 * Mock payment confirmation: flips a pending/authorized payment to 'succeeded'
 * and notifies both the customer and the provider (payment_succeeded).
 */
async function confirmMockPayment(paymentId, userId) {
  const result = await supportRepository.markMockPaymentSucceeded(paymentId, userId);
  if (!result) {
    throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found, not yours, or already settled.');
  }
  const { payment, customerUserId, providerUserId } = result;
  await notifyUsers([customerUserId, providerUserId], NOTIFICATION_TYPES.PAYMENT_SUCCEEDED, {
    amountMinor: payment.amountMinor,
    currency: payment.currency,
    metadata: { paymentId: payment.id, bookingId: payment.bookingId },
    dedupeKey: `payment_succeeded:${payment.id}`,
  });
  return payment;
}

async function listPayments(userId, roles, query) {
  const provider = await providerForUser(userId, roles);
  const result = await supportRepository.listPayments(query, {
    admin: roles.includes('admin'),
    userId,
    providerId: provider?.id,
  });
  return { payments: result.items, pagination: paginationMeta(query, result.total) };
}

async function listNotifications(userId, query) {
  const result = await supportRepository.listNotifications(userId, query);
  return { notifications: result.items, pagination: paginationMeta(query, result.total) };
}

async function markNotificationRead(id, userId) {
  const notification = await supportRepository.markNotificationRead(id, userId);
  if (!notification) {
    throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification was not found.');
  }
  return notification;
}

module.exports = {
  authorizeConversation,
  confirmMockPayment,
  createConversation,
  createFavorite,
  createMessage,
  createMockPayment,
  createReview,
  deleteFavorite,
  getBookingReview,
  getProviderRatingSummary,
  listConversations,
  listFavorites,
  listMessages,
  listNotifications,
  listPayments,
  listProviderReviews,
  markNotificationRead,
};