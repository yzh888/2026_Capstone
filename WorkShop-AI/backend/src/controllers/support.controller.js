const supportService = require('../services/support.service');

async function createFavorite(request, response) {
  const favorite = await supportService.createFavorite(
    request.auth.userId,
    request.validated.params.providerId,
  );
  response.status(201).json({ favorite });
}

async function listFavorites(request, response) {
  response.status(200).json(await supportService.listFavorites(
    request.auth.userId,
    request.validated.query,
  ));
}

async function deleteFavorite(request, response) {
  await supportService.deleteFavorite(request.auth.userId, request.validated.params.providerId);
  response.status(200).json({ message: 'Favorite removed.' });
}

async function createConversation(request, response) {
  const result = await supportService.createConversation(
    request.auth.userId,
    request.validated.body,
  );

  response
    .status(result.replayed ? 200 : 201)
    .json({
      conversation: result.conversation,
    });
}

async function listConversations(request, response) {
  response.status(200).json(await supportService.listConversations(
    request.auth.userId,
    request.auth.roles,
    request.validated.query,
  ));
}

async function listMessages(request, response) {
  response.status(200).json(await supportService.listMessages(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
    request.validated.query,
  ));
}

async function createMessage(request, response) {
  const message = await supportService.createMessage(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
    request.validated.body.body,
  );
  response.status(201).json({ message });
}

async function createReview(request, response) {
  const review = await supportService.createReview(
    request.validated.params.bookingId,
    request.auth.userId,
    request.validated.body,
  );
  response.status(201).json({ review });
}

async function getBookingReview(request, response) {
  const review = await supportService.getBookingReview(
    request.validated.params.bookingId,
    request.auth.userId,
    request.auth.roles,
  );
  response.status(200).json({ review });
}

async function listProviderReviews(request, response) {
  response.status(200).json(await supportService.listProviderReviews(
    request.validated.params.providerId,
    request.validated.query,
  ));
}

async function getProviderRatingSummary(request, response) {
  const ratingSummary = await supportService.getProviderRatingSummary(
    request.validated.params.providerId,
  );
  response.status(200).json({ ratingSummary });
}

async function createMockPayment(request, response) {
  const payment = await supportService.createMockPayment(
    request.validated.params.bookingId,
    request.auth.userId,
  );
  response.status(201).json({ payment, mode: 'mock_lifecycle_only' });
}

async function confirmMockPayment(request, response) {
  const payment = await supportService.confirmMockPayment(
    request.validated.params.paymentId,
    request.auth.userId,
  );
  response.json({ payment, mode: 'mock_lifecycle_only' });
}

async function listPayments(request, response) {
  const result = await supportService.listPayments(
    request.auth.userId,
    request.auth.roles,
    request.validated.query,
  );
  // The mode describes this page only; each payment's processor is authoritative.
  const mockOnly = result.payments.length > 0
    && result.payments.every((payment) => payment.processor === 'workshop_ai_mock');
  response.status(200).json({
    ...result,
    mode: mockOnly ? 'mock_lifecycle_only' : 'payment_records',
  });
}

async function listNotifications(request, response) {
  response.status(200).json(await supportService.listNotifications(
    request.auth.userId,
    request.validated.query,
  ));
}

async function markNotificationRead(request, response) {
  const notification = await supportService.markNotificationRead(
    request.validated.params.id,
    request.auth.userId,
  );
  response.status(200).json({ notification });
}

module.exports = {
  createConversation,
  createFavorite,
  createMessage,
  createMockPayment,
  confirmMockPayment,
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
