const { getPool } = require('../config/database');

const PROCESSOR = 'stripe';

function queryable(client) {
  return client || getPool();
}

function mapPayment(row) {
  if (!row) return null;
  return {
    id: row.id,
    bookingId: row.booking_id,
    payerId: row.payer_id,
    processor: row.processor,
    externalPaymentId: row.external_payment_id,
    amountMinor: Number(row.amount_minor),
    currency: row.currency,
    status: row.status,
    paidAt: row.paid_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function hasSucceededPayment(bookingId, client) {
  const result = await queryable(client).query(
    "SELECT 1 FROM payments WHERE booking_id = $1 AND status = 'succeeded' LIMIT 1",
    [bookingId],
  );
  return result.rowCount > 0;
}

/**
 * The newest Stripe payment of a booking that still has a live PaymentIntent
 * (not succeeded, refunded or cancelled). createStripePayment reuses it instead
 * of opening a second intent. Rows whose Stripe create call never returned an
 * id are ignored: no client ever got a clientSecret for them.
 */
async function findOpenStripePayment(bookingId, client) {
  const result = await queryable(client).query(
    `
      SELECT *
      FROM payments
      WHERE booking_id = $1
        AND processor = $2
        AND status IN ('pending', 'failed', 'authorized')
        AND external_payment_id IS NOT NULL
      ORDER BY created_at DESC
      LIMIT 1
    `,
    [bookingId, PROCESSOR],
  );
  return mapPayment(result.rows[0]);
}

async function createPendingPayment(booking, payerId, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO payments (booking_id, payer_id, processor, amount_minor, currency, status)
      VALUES ($1, $2, $3, $4, $5, 'pending')
      RETURNING *
    `,
    [booking.id, payerId, PROCESSOR, booking.agreedPriceMinor, booking.currency],
  );
  return mapPayment(result.rows[0]);
}

async function attachExternalId(paymentId, externalPaymentId, client) {
  const result = await queryable(client).query(
    'UPDATE payments SET external_payment_id = $2 WHERE id = $1 RETURNING *',
    [paymentId, externalPaymentId],
  );
  return mapPayment(result.rows[0]);
}

const PARTY_COLUMNS = `
  p.*,
  b.status AS booking_status,
  b.customer_id AS booking_customer_id,
  pr.user_id AS provider_user_id
`;

function mapWithParties(row) {
  if (!row) return null;
  return {
    payment: mapPayment(row),
    bookingStatus: row.booking_status,
    customerUserId: row.booking_customer_id,
    providerUserId: row.provider_user_id,
  };
}

async function findStripePaymentById(paymentId, client) {
  const result = await queryable(client).query(
    `
      SELECT ${PARTY_COLUMNS}
      FROM payments p
      JOIN bookings b ON b.id = p.booking_id
      JOIN providers pr ON pr.id = b.provider_id
      WHERE p.id = $1 AND p.processor = $2
    `,
    [paymentId, PROCESSOR],
  );
  return mapWithParties(result.rows[0]);
}

async function findStripePaymentByExternalId(externalPaymentId, client) {
  const result = await queryable(client).query(
    `
      SELECT ${PARTY_COLUMNS}
      FROM payments p
      JOIN bookings b ON b.id = p.booking_id
      JOIN providers pr ON pr.id = b.provider_id
      WHERE p.processor = $1 AND p.external_payment_id = $2
    `,
    [PROCESSOR, externalPaymentId],
  );
  return mapWithParties(result.rows[0]);
}

/**
 * Moves a payment to `status` only if that is a real change and the payment
 * is not already final (succeeded/refunded). Returns the updated payment, or
 * null when nothing changed, so callers send the success notification exactly
 * once even if the sync endpoint and the webhook both report the same result.
 */
async function applyStatus(paymentId, status, client) {
  const result = await queryable(client).query(
    `
      UPDATE payments
      SET status = $2,
          paid_at = CASE WHEN $2 = 'succeeded' THEN COALESCE(paid_at, NOW()) ELSE paid_at END
      WHERE id = $1
        AND status <> $2
        AND status NOT IN ('succeeded', 'refunded')
      RETURNING *
    `,
    [paymentId, status],
  );
  return mapPayment(result.rows[0]);
}

/**
 * succeeded -> refunded. Returns null when the payment was not succeeded any
 * more (e.g. a second refund request raced this one), so only one caller
 * sends the refund notification.
 */
async function markRefunded(paymentId, client) {
  const result = await queryable(client).query(
    `
      UPDATE payments
      SET status = 'refunded'
      WHERE id = $1 AND status = 'succeeded'
      RETURNING *
    `,
    [paymentId],
  );
  return mapPayment(result.rows[0]);
}

module.exports = {
  PROCESSOR,
  applyStatus,
  attachExternalId,
  createPendingPayment,
  findStripePaymentByExternalId,
  findOpenStripePayment,
  findStripePaymentById,
  hasSucceededPayment,
  markRefunded,
};
