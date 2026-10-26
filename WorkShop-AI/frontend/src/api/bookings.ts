import { apiRequest, cachedApiRead } from './client';
import type { AdminBookingTrend, AdminReportDays, Booking, BookingStatus, Pagination, Quote, ServiceRequest, Location, ProviderProfile } from '../types/api';

export const bookingsApi = {
  get: (id: string, signal?: AbortSignal, force = false) => cachedApiRead<{ booking: Booking }>(`/bookings/${encodeURIComponent(id)}`, signal, force),
  list: (page = 1, signal?: AbortSignal, force = false) => cachedApiRead<{ bookings: Booking[]; pagination: Pagination }>(`/bookings?page=${page}&limit=100`, signal, force),
  // The API currently mixes participant roles. Only a complete result can be
  // filtered, paginated and sorted locally without misleading totals.
  async all(signal?: AbortSignal, force = false) {
    const items = new Map<string, Booking>();
    for (let page = 1; ; page++) {
      signal?.throwIfAborted();
      const result = await bookingsApi.list(page, signal, force);
      result.bookings.forEach(item => items.set(item.id, item));
      if (page >= result.pagination.totalPages) return [...items.values()];
    }
  },
  create: (body: { quoteId: string; locationId: string; startsAt: string; endsAt: string }) =>
    apiRequest<{ booking: Booking }>('/bookings', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: string, status: Exclude<BookingStatus, 'pending'>) =>
    apiRequest<{ booking: Booking }>(`/bookings/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  quote: (id: string, signal?: AbortSignal, force = false) => cachedApiRead<{ quote: Quote }>(`/quotes/${encodeURIComponent(id)}`, signal, force),
  // Request summaries are immutable enough for a longer shared cache. This keeps
  // booking cards from re-reading the same linked request when users switch tabs.
  request: (id: string, signal?: AbortSignal, force = false) => cachedApiRead<{ serviceRequest: ServiceRequest }>(`/service-requests/${encodeURIComponent(id)}`, signal, force, 300_000),
  provider: (id: string, signal?: AbortSignal, force = false) => cachedApiRead<{ provider: ProviderProfile }>(`/providers/${encodeURIComponent(id)}`, signal, force, 60_000, false),
  ownProvider: (signal?: AbortSignal) => cachedApiRead<{ provider: ProviderProfile }>('/providers/me', signal),
  async locations(signal?: AbortSignal) {
    const items: Location[] = [];
    for (let page = 1; ; page++) {
      signal?.throwIfAborted();
      const result = await cachedApiRead<{ locations: Location[]; pagination: Pagination }>(`/locations?page=${page}&limit=100`, signal, false, 300_000, false);
      items.push(...result.locations);
      if (page >= result.pagination.totalPages) return items;
    }
  },
  adminTrend: (days: AdminReportDays, signal?: AbortSignal) => apiRequest<AdminBookingTrend>(
    `/admin/analytics/bookings?days=${days}`,
    { signal },
  ),
};
