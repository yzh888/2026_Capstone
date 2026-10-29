import { apiRequest } from './client';
import type { AdminFinancialSummary, AdminFinancialTrend, AdminReportDays, CreateStripePaymentResponse, Pagination, Payment, SyncStripePaymentResponse } from '../types/api';

export const paymentsApi = {
  refundStripe: (paymentId: string, reason: import('../types/api').RefundReason) =>
    apiRequest<import('../types/api').RefundResponse>(`/payments/${encodeURIComponent(paymentId)}/stripe/refund`, {
      method: 'POST', body: JSON.stringify({ reason }),
    }),
  list: ({
    page = 1,
    limit = 20,
    status,
    signal,
  }: {
    page?: number;
    limit?: number;
    status?: Payment['status'];
    signal?: AbortSignal;
  } = {}) => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) query.set('status', status);
    return apiRequest<{ payments: Payment[]; pagination: Pagination }>(
      `/payments?${query}`,
      { signal },
    );
  },
  createStripe: (bookingId: string) => apiRequest<CreateStripePaymentResponse>(
    `/bookings/${encodeURIComponent(bookingId)}/payments/stripe`,
    { method: 'POST', body: JSON.stringify({}) },
  ),
  syncStripe: (paymentId: string) => apiRequest<SyncStripePaymentResponse>(
    `/payments/${encodeURIComponent(paymentId)}/stripe/sync`,
    { method: 'POST' },
  ),
  async all(signal?: AbortSignal) {
    const payments: Payment[] = [];
    for (let page = 1; ; page++) {
      signal?.throwIfAborted();
      const result = await apiRequest<{ payments: Payment[]; pagination: Pagination }>(
        `/payments?page=${page}&limit=100`,
        { signal },
      );
      payments.push(...result.payments);
      if (page >= result.pagination.totalPages) return payments;
    }
  },
  adminFinancialSummary: (currency: string, days: AdminReportDays, signal?: AbortSignal) => {
    const query = new URLSearchParams({ currency, days: String(days) });
    return apiRequest<AdminFinancialSummary>(`/admin/financial/summary?${query}`, { signal });
  },
  adminFinancialTrend: (currency: string, days: AdminReportDays, signal?: AbortSignal) => {
    const query = new URLSearchParams({ currency, days: String(days) });
    return apiRequest<AdminFinancialTrend>(`/admin/financial/trend?${query}`, { signal });
  },
};
