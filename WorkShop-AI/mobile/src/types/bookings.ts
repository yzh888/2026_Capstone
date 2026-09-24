import type { Pagination } from '@/src/types/search';

export type BookingStatus =
  | 'pending'
  | 'confirmed'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export interface Booking {
  id: string;
  customerId: string;
  providerId: string;
  serviceId: string | null;
  serviceRequestId: string;
  quoteId: string;
  locationId: string;
  startsAt: string;
  endsAt: string;
  agreedPriceMinor: number;
  currency: string;
  status: BookingStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBookingPayload {
  quoteId: string;
  locationId: string;
  startsAt: string;
  endsAt: string;
}

export interface BookingsResponse {
  bookings: Booking[];
  pagination: Pagination;
}
