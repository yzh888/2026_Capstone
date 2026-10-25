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
export type ProviderResponseStatus = 'pending' | 'needs_information' | 'declined';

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
  providerResponseStatus: ProviderResponseStatus;
  providerResponseNote: string | null;
  providerResponseReason?: DeclineReasonCode | null;
  providerResponseUpdatedAt: string | null;
}

export type DeclineReasonCode = 'unavailable_time' | 'service_area' | 'service_scope' | 'agreement' | 'other';

export interface DeclineProviderResponsePayload {
  status: 'declined';
  note?: string | null;
}

export interface ServiceRequestAttachment {
  id: string;
  serviceRequestId: string;
  originalFilename: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'video/mp4';
  sizeBytes: number;
  createdAt: string;
  downloadPath: string;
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

export type QuoteStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'withdrawn'
  | 'expired';

export interface Quote {
  id: string;
  serviceRequestId: string;
  providerId: string;
  serviceId: string | null;
  amountMinor: number;
  currency: string;
  message: string | null;
  proposedStartAt: string | null;
  proposedEndAt: string | null;
  status: QuoteStatus;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateQuotePayload {
  serviceId?: string | null;
  amountMinor: number;
  currency?: string;
  message?: string | null;
  proposedStartAt?: string | null;
  proposedEndAt?: string | null;
  expiresAt?: string | null;
}

export interface QuotesResponse {
  quotes: Quote[];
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

export type ReferenceRequestStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'answered';

export interface ReferenceRequest {
  id: string;
  providerId: string;
  serviceRequestId?: string;
  requestMessage: string | null;
  responseText: string | null;
  status: ReferenceRequestStatus;
  decisionAt: string | null;
  answeredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReferenceRequestsResponse {
  referenceRequests: ReferenceRequest[];
  pagination: Pagination;
}
