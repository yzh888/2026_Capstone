/**
 * Stripe sandbox payments for bookings.
 *
 * Flow (backend only):
 *   1. POST /bookings/:bookingId/payments/stripe
 *      -> a `payments` row (processor 'stripe', status pending) plus a Stripe
 *         PaymentIntent for the booking amount. Returns `clientSecret`, which a
 *         frontend can later hand to Stripe Elements to collect a real card.
 *   2. Without a frontend, POST /payments/:paymentId/stripe/test-confirm with
 *      { "card": "visa" | "mastercard" | "declined" } confirms the intent with
 *      one of Stripe's built-in test cards (test mode keys only).
 *   3. The local row follows Stripe through POST /payments/:paymentId/stripe/sync
 *      or, when STRIPE_WEBHOOK_SECRET is set, the webhook. The Stripe intent is
 *      the source of truth; the `payments` row is never set from client input.
 *
 * Card numbers never reach this server: Stripe holds them, we only store the
 * PaymentIntent id and show the brand/last4 Stripe reports back.
 */
const { getStripeConfig } = require('../config/env');
const workflowRepository = require('../repositories/workflow.repository');
const stripePaymentRepository = require('../repositories/stripe-payment.repository');
const { getStripe } = require('./stripe-client.service');
const { notifyUsers, NOTIFICATION_TYPES } = require('./notification.service');
const { AppError } = require('../utils/app-error');

// Stripe's ready-made test PaymentMethods (they only exist in test mode).
const TEST_PAYMENT_METHODS = Object.freeze({
  visa: 'pm_card_visa',
  mastercard: 'pm_card_mastercard',
  declined: 'pm_card_chargeDeclined',
});

function stripeError(error) {
  return new AppError(502, 'STRIPE_ERROR', `Stripe request failed: ${error?.message || 'unknown error'}`);
}

// Stripe PaymentIntent status -> our payments.status.
function localStatusFor(intent) {
  switch (intent.status) {
    case 'succeeded':
      return 'succeeded';
    case 'canceled':
      return 'cancelled';
    case 'requires_capture':
      return 'authorized';
    case 'requires_payment_method':
      // A confirm attempt that the card network refused leaves the intent here
      // with last_payment_error set.
      return intent.last_payment_error ? 'failed' : 'pending';
    default:
      return 'pending';
  }
}

function cardFrom(intent) {
  const charge = intent.latest_charge && typeof intent.latest_charge === 'object' ? intent.latest_charge : null;
  const card = charge?.payment_method_details?.card;
  if (!card) return null;
  return { brand: card.brand, last4: card.last4, expMonth: card.exp_month, expYear: card.exp_year };
}

function declineFrom(intent) {
  const error = intent.last_payment_error;
  if (!error) return null;
  return { code: error.decline_code || error.code || null, message: error.message || null };
}

async function retrieveIntent(externalPaymentId) {
  try {
    return await getStripe().paymentIntents.retrieve(externalPaymentId, { expand: ['latest_charge'] });
  } catch (error) {
    throw stripeError(error);
  }
}

/**
 * Copies the intent's state onto the local row. Sends payment_succeeded to the
 * customer and the provider the first time the row becomes succeeded.
 */
async function applyIntent(record, intent) {
  const status = localStatusFor(intent);
  const updated = await stripePaymentRepository.applyStatus(record.payment.id, status);
  const payment = updated || record.payment;

  if (updated && updated.status === 'succeeded') {
    await notifyUsers([record.customerUserId, record.providerUserId], NOTIFICATION_TYPES.PAYMENT_SUCCEEDED, {
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      metadata: { paymentId: payment.id, bookingId: payment.bookingId, processor: 'stripe' },
      dedupeKey: `payment_succeeded:${payment.id}`,
    });
  }

  return {
    payment,
    stripe: {
      paymentIntentId: intent.id,
      status: intent.status,
      card: cardFrom(intent),
      decline: status === 'failed' ? declineFrom(intent) : null,
    },
  };
}

async function createStripePayment(bookingId, userId) {
  const stripe = getStripe(); // 503 before any database write when not configured
  const { publishableKey } = getStripeConfig();

  const booking = await workflowRepository.findBookingById(bookingId);
  if (!booking) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking was not found.');
  if (booking.customerId !== userId) {
    throw new AppError(403, 'FORBIDDEN', 'Only the booking customer can pay for this booking.');
  }
  if (booking.status === 'cancelled') {
    throw new AppError(409, 'BOOKING_CANCELLED', 'A cancelled booking cannot be paid.');
  }
  if (!(booking.agreedPriceMinor > 0)) {
    throw new AppError(409, 'BOOKING_PRICE_MISSING', 'This booking has no agreed price to charge.');
  }
  if (await stripePaymentRepository.hasSucceededPayment(booking.id)) {
    throw new AppError(409, 'BOOKING_ALREADY_PAID', 'This booking has already been paid.');
  }

  const payment = await stripePaymentRepository.createPendingPayment(booking, userId);

  let intent;
  try {
    intent = await stripe.paymentIntents.create(
      {
        amount: payment.amountMinor,
        currency: payment.currency.toLowerCase(),
        // Newer Stripe API versions reject payment_method_types: the methods
        // shown come from Dashboard settings. 'never' keeps only methods that
        // need no browser redirect (cards), so a server-side confirm with a
        // test card works without a return_url.
        automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
        description: `WorkShop AI booking ${booking.id}`,
        metadata: { paymentId: payment.id, bookingId: booking.id, payerId: userId },
      },
      // Retrying the same create call never makes a second charge.
      { idempotencyKey: `workshop-payment-${payment.id}` },
    );
  } catch (error) {
    await stripePaymentRepository.applyStatus(payment.id, 'failed');
    throw stripeError(error);
  }

  const saved = await stripePaymentRepository.attachExternalId(payment.id, intent.id);
  return {
    payment: saved,
    stripe: {
      paymentIntentId: intent.id,
      status: intent.status,
      clientSecret: intent.client_secret,
      publishableKey,
    },
  };
}

async function requireOwnedPayment(paymentId, userId) {
  const record = await stripePaymentRepository.findStripePaymentById(paymentId);
  if (!record || record.payment.payerId !== userId) {
    // Same answer for "missing" and "not yours", so ids cannot be probed.
    throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Stripe payment was not found.');
  }
  if (!record.payment.externalPaymentId) {
    throw new AppError(409, 'PAYMENT_NOT_STARTED', 'This payment has no Stripe PaymentIntent.');
  }
  return record;
}

async function syncStripePayment(paymentId, userId) {
  getStripe();
  const record = await requireOwnedPayment(paymentId, userId);
  const intent = await retrieveIntent(record.payment.externalPaymentId);
  return applyIntent(record, intent);
}

/**
 * Sandbox only: pays the intent with a Stripe test card so the whole flow can
 * be shown from Swagger/Postman. Refused with a live key.
 */
async function testConfirmStripePayment(paymentId, userId, card) {
  const stripe = getStripe();
  if (!getStripeConfig().testMode) {
    throw new AppError(403, 'STRIPE_TEST_MODE_ONLY', 'Test-card confirmation is only available with a test-mode key.');
  }
  const record = await requireOwnedPayment(paymentId, userId);
  if (!['pending', 'failed'].includes(record.payment.status)) {
    throw new AppError(409, 'PAYMENT_NOT_PENDING', `Payment is already ${record.payment.status}.`);
  }

  try {
    await stripe.paymentIntents.confirm(record.payment.externalPaymentId, {
      payment_method: TEST_PAYMENT_METHODS[card],
    });
  } catch (error) {
    // A declined test card is an expected outcome, not a server error: the
    // intent now carries last_payment_error and the sync below marks it failed.
    if (error?.type !== 'StripeCardError') throw stripeError(error);
  }

  const intent = await retrieveIntent(record.payment.externalPaymentId);
  return applyIntent(record, intent);
}

const WEBHOOK_EVENTS = new Set([
  'payment_intent.succeeded',
  'payment_intent.payment_failed',
  'payment_intent.canceled',
  'payment_intent.amount_capturable_updated',
]);

/**
 * POST /payments/stripe/webhook. `rawBody` must be the exact bytes Stripe
 * sent (express.raw), or the signature check fails.
 */
async function handleStripeWebhook(rawBody, signature) {
  const stripe = getStripe();
  const { webhookSecret } = getStripeConfig();
  if (!webhookSecret) {
    throw new AppError(503, 'STRIPE_WEBHOOK_NOT_CONFIGURED', 'STRIPE_WEBHOOK_SECRET is not set.');
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (_error) {
    throw new AppError(400, 'INVALID_STRIPE_SIGNATURE', 'Stripe webhook signature verification failed.');
  }

  if (!WEBHOOK_EVENTS.has(event.type)) return { received: true, handled: false };

  const record = await stripePaymentRepository.findStripePaymentByExternalId(event.data.object.id);
  // Intents created outside this app (e.g. from the dashboard) are ignored.
  if (!record) return { received: true, handled: false };

  // Re-read the intent rather than trusting the event body, so late or
  // out-of-order events cannot move the row backwards.
  const intent = await retrieveIntent(event.data.object.id);
  await applyIntent(record, intent);
  return { received: true, handled: true };
}

module.exports = {
  TEST_PAYMENT_METHODS,
  createStripePayment,
  handleStripeWebhook,
  localStatusFor,
  syncStripePayment,
  testConfirmStripePayment,
};
