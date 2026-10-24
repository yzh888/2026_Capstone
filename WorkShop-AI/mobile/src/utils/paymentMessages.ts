import { ApiError } from '../api/client';
import i18n from '../i18n';
import type { PaymentStatus, StripePaymentSheetOutcome } from '../types/payments';
import { TranslatableError, type UserMessage } from './errors';

// Stripe's own error text can be in any language, so it is never shown. Known decline
// codes get a translated message; any other code uses the general failure text.
const STRIPE_ERROR_CODES = [
  'card_declined',
  'insufficient_funds',
  'lost_card',
  'stolen_card',
  'expired_card',
  'incorrect_cvc',
  'incorrect_number',
  'invalid_expiry_month',
  'invalid_expiry_year',
  'processing_error',
  'authentication_required',
  'payment_intent_authentication_failure',
];

const PAYMENT_START_ERROR_CODES = [
  'BOOKING_ALREADY_PAID',
  'BOOKING_CANCELLED',
  'BOOKING_PRICE_MISSING',
  'PAYMENT_NOT_FOUND',
  'STRIPE_NOT_CONFIGURED',
];

/** Message for a failed payment, from the decline code the backend reported. */
export function stripeDeclineMessage(code: string | null | undefined): UserMessage {
  return code && STRIPE_ERROR_CODES.includes(code)
    ? { key: `payments.stripeErrors.${code}` }
    : { key: 'payments.resultScreen.failed' };
}

/** Message for an error thrown while starting a payment from the booking detail screen. */
export function paymentStartError(error: unknown): UserMessage {
  if (error instanceof ApiError) {
    if (PAYMENT_START_ERROR_CODES.includes(error.code)) {
      return { key: `payments.startErrors.${error.code}` };
    }
    if (error.status === 401) return { key: 'bookings.errors.sessionExpired' };
    // A conflict explains itself (for example, the booking changed), so the server message is used.
    if (error.status === 409) return { error };
    if (error.status === 429) return { key: 'errors.RATE_LIMITED' };
  }
  if (error instanceof TranslatableError) return { error };
  return { key: 'payments.startErrors.startFailed' };
}

export function paymentStatusLabel(status: PaymentStatus) {
  return i18n.t(`bookings.paymentStatus.${status}`, { defaultValue: status });
}

/** The message shown on the payment result screen. Only codes and states go in; text comes out at render time. */
export function paymentResultMessage({
  status,
  unavailable,
  declineCode,
  sheetOutcome,
}: {
  status: PaymentStatus | undefined;
  unavailable: boolean;
  declineCode: string | null;
  sheetOutcome: StripePaymentSheetOutcome | undefined;
}): UserMessage {
  const processing = status === 'pending' || status === 'authorized';
  if (status === 'succeeded') return { key: 'payments.resultScreen.succeeded' };
  if (status === 'failed') return stripeDeclineMessage(declineCode);
  if (status === 'cancelled') return { key: 'payments.resultScreen.cancelled' };
  if (status === 'refunded') return { key: 'payments.resultScreen.refunded' };
  if (unavailable) return { key: 'payments.resultScreen.unavailable' };
  if (processing && sheetOutcome === 'cancelled') return { key: 'payments.resultScreen.sheetCancelled' };
  if (processing && sheetOutcome === 'init_error') return { key: 'payments.resultScreen.sheetInitError' };
  if (processing && sheetOutcome === 'error') return { key: 'payments.resultScreen.sheetError' };
  return { key: 'payments.resultScreen.notFinal' };
}
