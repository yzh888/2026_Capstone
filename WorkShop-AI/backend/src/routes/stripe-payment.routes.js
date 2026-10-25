const express = require('express');
const { z } = require('zod');
const stripePaymentController = require('../controllers/stripe-payment.controller');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const { idParams } = require('../validators/common.validators');

// Express 5 leaves request.body undefined when no JSON body is sent (e.g.
// Swagger "Try it out" with an empty body), so a missing body counts as {}.
const orEmpty = (schema) => z.preprocess((value) => (value === undefined ? {} : value), schema);

const emptyBodySchema = orEmpty(z.object({}).strict());
const testConfirmBodySchema = orEmpty(
  z.object({ card: z.enum(['visa', 'mastercard', 'declined']).default('visa') }).strict(),
);
const refundBodySchema = orEmpty(
  z.object({
    reason: z.enum(['requested_by_customer', 'duplicate', 'fraudulent']).default('requested_by_customer'),
  }).strict(),
);

// Mounted at /api/v1/bookings
const bookingStripeRouter = express.Router();
bookingStripeRouter.post(
  '/:bookingId/payments/stripe',
  authenticate,
  requireRole('customer'),
  validateRequest({ params: idParams('bookingId'), body: emptyBodySchema }),
  asyncHandler(stripePaymentController.createStripePayment),
);

// Mounted at /api/v1/payments
const stripePaymentRouter = express.Router();
stripePaymentRouter.post(
  '/:paymentId/stripe/test-confirm',
  authenticate,
  validateRequest({ params: idParams('paymentId'), body: testConfirmBodySchema }),
  asyncHandler(stripePaymentController.testConfirmStripePayment),
);
stripePaymentRouter.post(
  '/:paymentId/stripe/sync',
  authenticate,
  validateRequest({ params: idParams('paymentId') }),
  asyncHandler(stripePaymentController.syncStripePayment),
);
stripePaymentRouter.post(
  '/:paymentId/stripe/refund',
  authenticate,
  validateRequest({ params: idParams('paymentId'), body: refundBodySchema }),
  asyncHandler(stripePaymentController.refundStripePayment),
);

// Must be registered in app.js BEFORE express.json(): Stripe signs the raw
// bytes, and a parsed-then-reserialised body no longer matches the signature.
const stripeWebhookHandler = [
  express.raw({ type: 'application/json', limit: '1mb' }),
  asyncHandler(stripePaymentController.handleStripeWebhook),
];

module.exports = { bookingStripeRouter, stripePaymentRouter, stripeWebhookHandler };
