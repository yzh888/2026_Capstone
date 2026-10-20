import { apiRequest } from './client';
import type { BookingReview, ReviewInput, RatingSummary, TrustScore } from '../types/ratings';
const read = <T>(path: string, signal?: AbortSignal, authenticated = true) => apiRequest<T>(path, { signal, cache: 'no-store' }, authenticated);
export const ratingsApi = {
  booking: (id: string, signal?: AbortSignal) => read<{ review: BookingReview }>(`/bookings/${encodeURIComponent(id)}/reviews`, signal),
  summary: (id: string, signal?: AbortSignal) => read<{ ratingSummary: RatingSummary }>(`/providers/${encodeURIComponent(id)}/rating-summary`, signal, false),
  trust: (id: string, signal?: AbortSignal) => read<{ trustScore: TrustScore }>(`/providers/${encodeURIComponent(id)}/trust-score`, signal, false),
  create: (id: string, body: ReviewInput) => apiRequest<{ review: BookingReview }>(`/bookings/${encodeURIComponent(id)}/reviews`, { method: 'POST', body: JSON.stringify(body) }),
};
