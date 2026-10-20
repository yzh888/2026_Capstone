import { apiClient } from '@/src/api/client';
import type {
  Booking,
  BookingStatus,
  BookingsResponse,
  CreateBookingPayload,
} from '@/src/types/bookings';

interface ListBookingsOptions {
  page?: number;
  limit?: number;
  status?: BookingStatus;
  signal?: AbortSignal;
}

export const bookingsApi = {
  get: (bookingId: string, signal?: AbortSignal, fresh = false) =>
    apiClient[fresh ? 'getFresh' : 'get']<{ booking: Booking }>(
      `/bookings/${encodeURIComponent(bookingId)}`,
      { signal },
    ),
  list: ({ page = 1, limit = 100, status, signal }: ListBookingsOptions = {}) =>
    apiClient.get<BookingsResponse>('/bookings', {
      query: { page, limit, status },
      signal,
    }),
  async all(signal?: AbortSignal) {
    const bookings = new Map<string, Booking>();
    for (let page = 1; ; page += 1) {
      if (signal?.aborted) {
        const abortError = new Error('The operation was aborted.');
        abortError.name = 'AbortError';
        throw abortError;
      }

      const response = await bookingsApi.list({ page, limit: 100, signal });
      response.bookings.forEach((booking) => bookings.set(booking.id, booking));
      if (page >= response.pagination.totalPages) return [...bookings.values()];
    }
  },
  create: (payload: CreateBookingPayload) =>
    apiClient.post<{ booking: Booking }>('/bookings', { body: payload }),
  updateStatus: (
    bookingId: string,
    status: Exclude<BookingStatus, 'pending'>,
  ) =>
    apiClient.patch<{ booking: Booking }>(
      `/bookings/${encodeURIComponent(bookingId)}`,
      { body: { status } },
    ),
  cancel: (bookingId: string) =>
    bookingsApi.updateStatus(bookingId, 'cancelled'),
};

export function findActiveBooking(
  bookings: Booking[],
  customerId: string,
  requestId: string,
  quoteId: string,
) {
  return bookings.find(
    (booking) =>
      booking.customerId === customerId &&
      booking.status !== 'cancelled' &&
      (booking.serviceRequestId === requestId || booking.quoteId === quoteId),
  );
}
