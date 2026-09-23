import { apiClient } from '@/src/api/client';
import type {
  CreateServiceRequestPayload,
  ServiceRequest,
  ServiceRequestsResponse,
  ServiceRequestStatus,
} from '@/src/types/serviceRequests';

interface ListServiceRequestsOptions {
  page?: number;
  limit?: number;
  status?: ServiceRequestStatus;
  signal?: AbortSignal;
}

export const serviceRequestsApi = {
  create: (payload: CreateServiceRequestPayload) =>
    apiClient.post<{ serviceRequest: ServiceRequest }>('/service-requests', {
      body: payload,
    }),
  list: ({
    page = 1,
    limit = 10,
    status,
    signal,
  }: ListServiceRequestsOptions = {}) =>
    apiClient.get<ServiceRequestsResponse>('/service-requests', {
      query: { page, limit, status },
      signal,
    }),
  get: (requestId: string, signal?: AbortSignal) =>
    apiClient.get<{ serviceRequest: ServiceRequest }>(
      `/service-requests/${encodeURIComponent(requestId)}`,
      { signal },
    ),
};
