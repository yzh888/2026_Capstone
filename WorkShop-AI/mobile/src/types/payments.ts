import type { Pagination } from '@/src/types/search';

export type PaymentStatus =
  | 'pending'
  | 'authorized'
  | 'succeeded'
  | 'failed'
  | 'refunded'
  | 'cancelled';

export type StripePaymentSheetOutcome =
  | 'completed'
  | 'cancelled'
  | 'error'
  | 'init_error';

export interface Payment {
  id: string;
  bookingId: string;
  payerId: string;
  processor: string;
  externalPaymentId: string | null;
  amountMinor: number;
  currency: string;
  status: PaymentStatus;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentsResponse {
  payments: Payment[];
  pagination: Pagination;
  mode?: string;
}

export interface StripePaymentDetails {
  paymentIntentId: string;
  status: string;
  card?: {
    brand: string;
    last4: string;
    expMonth: number;
    expYear: number;
  } | null;
  decline?: {
    code: string | null;
    message: string | null;
  } | null;
}

export interface CreateStripePaymentResponse {
  payment: Payment;
  stripe: StripePaymentDetails & {
    clientSecret: string;
    publishableKey: string | null;
  };
}

export interface SyncStripePaymentResponse {
  payment: Payment;
  stripe: StripePaymentDetails;
}
