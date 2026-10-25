/**
 * Stripe sandbox payments for bookings.
 *
 * Flow (backend only):
 *   1. POST /bookings/:bookingId/payments/stripe
 *      -> a `payments` row (processor 'stripe', status pending) plus a Stripe
 *         PaymentIntent for the booking amount. Returns `clientSecret`, which a
 *         frontend can later hand to Stripe Elements to collect a real card.
 *         A booking has at most one payable intent: calling this again before
 *         the customer pays returns the same intent (`reused: true`).
 *   2. Without a frontend, POST /payments/:paymentId/stripe/test-confirm with
 *      { "card": "visa" | "mastercard" | "declined" } confirms the intent with
 *      one of Stripe's built-in test cards (test mode keys only).
 *   3. The local row follows Stripe through POST /payments/:paymentId/stripe/sync
 *      or, when STRIPE_WEBHOOK_SECRET is set, the webhook. The Stripe intent is
 *      the source of truth; the `payments` row is never set from client input.
 *   4. POST /payments/:paymentId/stripe/refund gives a full refund of a paid
 *      booking after the booking has been cancelled (admins: any time).
 *
 * Card numbers never reach this server: Stripe holds them, we only store the
 * PaymentIntent id and show the brand/last4 Stripe reports back.
 */
const { getStripeConfig } = require('../config/env');
const { withTransaction } = require('../config/database');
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

// Intent states a customer can still pay: hand the same clientSecret back.
const REUSABLE_INTENT_STATUSES = new Set(['requires_payment_method', 'requires_confirmation', 'requires_action']);
// Intent states where money has moved or is moving: never open another one.
const SETTLED_INTENT_STATUSES = new Set(['succeeded', 'processing', 'requires_capture']);

function intentMatchesBooking(intent, booking) {
  return Number(intent.amount) === Number(booking.agreedPriceMinor)
    && String(intent.currency || '').toLowerCase() === String(booking.currency || '').toLowerCase();
}

async function createIntentFor(stripe, payment, bookingId) {
  return stripe.paymentIntents.create(
    {
      amount: payment.amountMinor,
      currency: payment.currency.toLowerCase(),
      // Newer Stripe API versions reject payment_method_types: the methods
      // shown come from Dashboard settings. 'never' keeps only methods that
      // need no browser redirect (cards), so a server-side confirm with a
      // test card works without a return_url.
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
      description: `WorkShop AI booking ${bookingId}`,
      metadata: { paymentId: payment.id, bookingId, payerId: payment.payerId },
    },
    // Protects one payment row: the SDK's automatic retries of this call
    // never create a second intent. One-intent-per-booking is enforced by
    // the booking row lock in preparePayment.
    { idempotencyKey: `workshop-payment-${payment.id}` },
  );
}

/**
 * Runs inside one transaction holding `SELECT ... FOR UPDATE` on the booking,
 * so two calls for the same booking (double click, retry, two tabs) run one
 * after the other: the second one finds the first one's open payment and
 * reuses it instead of creating another PaymentIntent.
 *
 * Returns one of:
 *   { payment, intent, reused }       -> hand intent.client_secret back
 *   { payment, settledIntent }        -> an earlier attempt is paid / paying
 *   { stripeError }                   -> Stripe create failed (row kept as failed)
 */
async function preparePayment(stripe, bookingId, userId, client) {
  const booking = await workflowRepository.findBookingById(bookingId, client, true);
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
  if (await stripePaymentRepository.hasSucceededPayment(booking.id, client)) {
    throw new AppError(409, 'BOOKING_ALREADY_PAID', 'This booking has already been paid.');
  }

  const open = await stripePaymentRepository.findOpenStripePayment(booking.id, client);
  if (open) {
    const intent = await retrieveIntent(open.externalPaymentId);

    if (SETTLED_INTENT_STATUSES.has(intent.status)) {
      return { payment: open, settledIntent: intent };
    }
    if (REUSABLE_INTENT_STATUSES.has(intent.status) && intentMatchesBooking(intent, booking)) {
      return { payment: open, intent, reused: true };
    }
    if (REUSABLE_INTENT_STATUSES.has(intent.status)) {
      // The agreed price changed since this intent was made: close it at
      // Stripe so it can never be paid, then open a new one below.
      try {
        await stripe.paymentIntents.cancel(intent.id);
      } catch (error) {
        throw stripeError(error);
      }
    }
    // Cancelled at Stripe (just now or earlier): retire the local row.
    await stripePaymentRepository.applyStatus(open.id, 'cancelled', client);
  }

  const payment = await stripePaymentRepository.createPendingPayment(booking, userId, client);
  let intent;
  try {
    intent = await createIntentFor(stripe, payment, booking.id);
  } catch (error) {
    await stripePaymentRepository.applyStatus(payment.id, 'failed', client);
    return { stripeError: error };
  }
  const saved = await stripePaymentRepository.attachExternalId(payment.id, intent.id, client);
  return { payment: saved, intent, reused: false };
}

/**
 * Starts (or resumes) the Stripe payment of a booking. A booking has at most
 * one payable PaymentIntent at a time: calling this again while the customer
 * has not paid yet returns the same intent and clientSecret (`reused: true`).
 */
async function createStripePayment(bookingId, userId) {
  const stripe = getStripe(); // 503 before any database write when not configured
  const { publishableKey } = getStripeConfig();

  const result = await withTransaction((client) => preparePayment(stripe, bookingId, userId, client));

  if (result.stripeError) throw stripeError(result.stripeError);

  if (result.settledIntent) {
    // Bring the local row up to date (and notify once) before answering.
    const record = await stripePaymentRepository.findStripePaymentById(result.payment.id);
    if (record) await applyIntent(record, result.settledIntent);
    if (result.settledIntent.status === 'succeeded') {
      throw new AppError(409, 'BOOKING_ALREADY_PAID', 'This booking has already been paid.', {
        paymentId: result.payment.id,
      });
    }
    throw new AppError(409, 'PAYMENT_IN_PROGRESS', 'A payment for this booking is already being processed.', {
      paymentId: result.payment.id,
    });
  }

  return {
    payment: result.payment,
    reused: result.reused,
    stripe: {
      paymentIntentId: result.intent.id,
      status: result.intent.status,
      clientSecret: result.intent.client_secret,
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
  if (record.bookingStatus === 'cancelled') {
    throw new AppError(409, 'BOOKING_CANCELLED', 'A cancelled booking cannot be paid.');
  }
  // An older duplicate attempt must not charge a booking that is already paid.
  if (await stripePaymentRepository.hasSucceededPayment(record.payment.bookingId)) {
    throw new AppError(409, 'BOOKING_ALREADY_PAID', 'This booking has already been paid.');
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

/**
 * Full refund of a succeeded Stripe payment back to the original card.
 *
 * Rules:
 *  - the booking customer (payer), the booking's provider or an admin may
 *    refund; anyone else gets 404, like the other payment endpoints;
 *  - only a succeeded payment can be refunded, and only once;
 *  - the booking must be cancelled first (PATCH /bookings/:id with status
 *    cancelled, which already enforces the 24h cancellation cutoff), so a
 *    refund never leaves a live booking unpaid. Admins skip this check.
 *
 * Stripe is called with an idempotency key, so a retried request never
 * refunds twice even if our database update failed the first time.
 */
async function refundStripePayment(paymentId, userId, roles = [], reason = 'requested_by_customer') {
  const stripe = getStripe();
  const isAdmin = roles.includes('admin');

  const record = await stripePaymentRepository.findStripePaymentById(paymentId);
  const canAccess = record
    && (isAdmin || record.customerUserId === userId || record.providerUserId === userId);
  if (!canAccess) {
    throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Stripe payment was not found.');
  }

  const { payment } = record;
  if (payment.status === 'refunded') {
    throw new AppError(409, 'PAYMENT_ALREADY_REFUNDED', 'This payment has already been refunded.');
  }
  if (payment.status !== 'succeeded' || !payment.externalPaymentId) {
    throw new AppError(409, 'PAYMENT_NOT_REFUNDABLE', `Only a succeeded payment can be refunded (this one is ${payment.status}).`);
  }
  if (!isAdmin && record.bookingStatus !== 'cancelled') {
    throw new AppError(409, 'BOOKING_NOT_CANCELLED', 'Cancel the booking before refunding its payment.');
  }

  let refund;
  try {
    refund = await stripe.refunds.create(
      {
        payment_intent: payment.externalPaymentId,
        reason,
        metadata: { paymentId: payment.id, bookingId: payment.bookingId, refundedBy: userId },
      },
      { idempotencyKey: `workshop-refund-${payment.id}` },
    );
  } catch (error) {
    throw stripeError(error);
  }

  // Card refunds are normally 'succeeded' at once; 'pending' means Stripe has
  // accepted it and the money is on its way, so both count as refunded here.
  if (!['succeeded', 'pending'].includes(refund.status)) {
    throw new AppError(502, 'REFUND_FAILED', `Stripe refund ended as ${refund.status}.`, { refundId: refund.id });
  }

  const updated = await stripePaymentRepository.markRefunded(payment.id);
  if (updated) {
    await notifyUsers([record.customerUserId, record.providerUserId], NOTIFICATION_TYPES.PAYMENT_REFUNDED, {
      amountMinor: updated.amountMinor,
      currency: updated.currency,
      metadata: { paymentId: updated.id, bookingId: updated.bookingId, refundId: refund.id, processor: 'stripe' },
      dedupeKey: `payment_refunded:${updated.id}`,
    });
  }
  const latest = updated || (await stripePaymentRepository.findStripePaymentById(payment.id))?.payment || payment;

  return {
    payment: latest,
    refund: {
      id: refund.id,
      status: refund.status,
      amountMinor: refund.amount,
      currency: String(refund.currency || payment.currency).toUpperCase(),
      reason: refund.reason || reason,
    },
  };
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
  refundStripePayment,
  syncStripePayment,
  testConfirmStripePayment,
};
