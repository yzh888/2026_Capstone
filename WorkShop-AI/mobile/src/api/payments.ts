import {
  PaymentSheetError,
  type InitPaymentSheetResult,
  type PaymentSheet,
  type PresentPaymentSheetResult,
} from '@stripe/stripe-react-native';

import { apiClient } from '@/src/api/client';
import { colors } from '@/src/theme';
import type {
  CreateStripePaymentResponse,
  Payment,
  PaymentsResponse,
  PaymentStatus,
  StripePaymentSheetOutcome,
  SyncStripePaymentResponse,
} from '@/src/types/payments';

interface ListPaymentsOptions {
  page?: number;
  limit?: number;
  status?: PaymentStatus;
  signal?: AbortSignal;
  fresh?: boolean;
}

interface PaymentSheetMethods {
  initPaymentSheet(
    params: PaymentSheet.SetupParams,
  ): Promise<InitPaymentSheetResult>;
  presentPaymentSheet(): Promise<PresentPaymentSheetResult>;
}

let activeStripeSession: CreateStripePaymentResponse | null = null;

export function rememberStripePaymentSession(
  session: CreateStripePaymentResponse,
) {
  activeStripeSession = session;
}

export function getStripePaymentSession(
  paymentId: string,
  bookingId: string,
) {
  const session = activeStripeSession;
  return session?.payment.id === paymentId &&
    session.payment.bookingId === bookingId &&
    session.payment.processor === 'stripe'
    ? session
    : null;
}

export function clearStripePaymentSession(paymentId?: string) {
  if (!paymentId || activeStripeSession?.payment.id === paymentId) {
    activeStripeSession = null;
  }
}

export function canRetryStripePayment(
  session: CreateStripePaymentResponse | null,
  result: SyncStripePaymentResponse | null,
) {
  if (!session || !result) return false;
  return (
    session.payment.id === result.payment.id &&
    session.payment.bookingId === result.payment.bookingId &&
    session.stripe.paymentIntentId === result.stripe.paymentIntentId &&
    ['pending', 'failed'].includes(result.payment.status) &&
    result.stripe.status === 'requires_payment_method' &&
    Boolean(session.stripe.clientSecret)
  );
}

export async function presentStripePaymentSession(
  clientSecret: string,
  { initPaymentSheet, presentPaymentSheet }: PaymentSheetMethods,
): Promise<StripePaymentSheetOutcome> {
  const initialized = await initPaymentSheet({
    merchantDisplayName: 'Workshop AI',
    paymentIntentClientSecret: clientSecret,
    allowsDelayedPaymentMethods: false,
    returnURL: 'workshop-ai://stripe-redirect',
    style: 'alwaysLight',
    appearance: {
      colors: {
        primary: colors.primary,
        background: colors.surface,
        componentBackground: colors.surface,
        componentBorder: colors.border,
        componentDivider: colors.border,
        primaryText: colors.text,
        secondaryText: colors.muted,
        componentText: colors.text,
        placeholderText: colors.muted,
        icon: colors.primary,
        error: colors.error,
      },
    },
  });

  if (initialized.error) return 'init_error';

  const presented = await presentPaymentSheet();
  if (presented.error?.code === PaymentSheetError.Canceled) return 'cancelled';
  return presented.error ? 'error' : 'completed';
}

export const paymentsApi = {
  list: ({
    page = 1,
    limit = 20,
    status,
    signal,
    fresh = false,
  }: ListPaymentsOptions = {}) =>
    apiClient[fresh ? 'getFresh' : 'get']<PaymentsResponse>('/payments', {
      query: { page, limit, status },
      signal,
    }),
  createStripe: (bookingId: string) =>
    apiClient.post<CreateStripePaymentResponse>(
      `/bookings/${encodeURIComponent(bookingId)}/payments/stripe`,
      { body: {} },
    ),
  syncStripe: (paymentId: string) =>
    apiClient.post<SyncStripePaymentResponse>(
      `/payments/${encodeURIComponent(paymentId)}/stripe/sync`,
    ),
  async all(signal?: AbortSignal, fresh = false) {
    const payments: Payment[] = [];
    for (let page = 1; ; page += 1) {
      if (signal?.aborted) {
        const abortError = new Error('The operation was aborted.');
        abortError.name = 'AbortError';
        throw abortError;
      }

      const response = await paymentsApi.list({
        page,
        limit: 100,
        signal,
        fresh,
      });
      payments.push(...response.payments);
      if (page >= response.pagination.totalPages) return payments;
    }
  },
};
