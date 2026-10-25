const stripePaymentService = require('../services/stripe-payment.service');

async function createStripePayment(request, response) {
  const result = await stripePaymentService.createStripePayment(
    request.validated.params.bookingId,
    request.auth.userId,
  );
  // 200 when the booking's existing, still unpaid PaymentIntent is returned.
  response.status(result.reused ? 200 : 201).json(result);
}

async function testConfirmStripePayment(request, response) {
  const result = await stripePaymentService.testConfirmStripePayment(
    request.validated.params.paymentId,
    request.auth.userId,
    request.validated.body.card,
  );
  response.status(200).json(result);
}

async function syncStripePayment(request, response) {
  const result = await stripePaymentService.syncStripePayment(
    request.validated.params.paymentId,
    request.auth.userId,
  );
  response.status(200).json(result);
}

async function refundStripePayment(request, response) {
  const result = await stripePaymentService.refundStripePayment(
    request.validated.params.paymentId,
    request.auth.userId,
    request.auth.roles || [],
    request.validated.body.reason,
  );
  response.status(200).json(result);
}

async function handleStripeWebhook(request, response) {
  const result = await stripePaymentService.handleStripeWebhook(
    request.body,
    request.get('stripe-signature'),
  );
  response.status(200).json(result);
}

module.exports = {
  createStripePayment,
  handleStripeWebhook,
  refundStripePayment,
  syncStripePayment,
  testConfirmStripePayment,
};
