import type { Pagination } from '@/src/types/search';

export type ServiceRequestUrgency = 'low' | 'normal' | 'high' | 'emergency';
export type ServiceRequestStatus =
  | 'draft'
  | 'open'
  | 'matched'
  | 'quoted'
  | 'booked'
  | 'cancelled'
  | 'closed';

export interface ServiceRequest {
  id: string;
  customerId?: string;
  categoryId: string | null;
  locationId: string;
  providerId: string | null;
  serviceId: string | null;
  submissionId: string | null;
  rawQuery: string;
  description: string | null;
  budgetMinMinor: number | null;
  budgetMaxMinor: number | null;
  currency: string;
  preferredStartAt: string | null;
  preferredEndAt: string | null;
  urgency: ServiceRequestUrgency;
  status: ServiceRequestStatus;
  createdAt: string;
  updatedAt: string;
  providerResponseStatus: 'pending' | 'needs_information' | 'declined';
  providerResponseNote: string | null;
  providerResponseUpdatedAt: string | null;
}

export interface CreateServiceRequestPayload {
  rawQuery: string;
  description?: string | null;
  categoryId?: string | null;
  locationId: string;
  providerId: string;
  serviceId?: string;
  submissionId?: string;
  budgetMinMinor?: number | null;
  budgetMaxMinor?: number | null;
  currency?: string;
  preferredStartAt?: string | null;
  preferredEndAt?: string | null;
  urgency?: ServiceRequestUrgency;
  status?: 'draft' | 'open';
}

export interface ServiceRequestsResponse {
  serviceRequests: ServiceRequest[];
  pagination: Pagination;
}

export interface Location {
  id: string;
  countryCode: string;
  city: string;
  district: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface LocationsResponse {
  locations: Location[];
  pagination: Pagination;
}
