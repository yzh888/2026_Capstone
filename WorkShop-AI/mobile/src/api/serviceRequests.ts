import { apiClient } from '@/src/api/client';
import type {
  CreateQuotePayload,
  CreateServiceRequestPayload,
  Quote,
  QuotesResponse,
  ServiceRequest,
  ServiceRequestsResponse,
  ServiceRequestStatus,
  ServiceRequestAttachment,
} from '@/src/types/serviceRequests';

interface ListServiceRequestsOptions {
  page?: number;
  limit?: number;
  status?: ServiceRequestStatus;
  signal?: AbortSignal;
}

interface ListQuotesOptions {
  page?: number;
  limit?: number;
  signal?: AbortSignal;
}

export const serviceRequestsApi = {
  create: (payload: CreateServiceRequestPayload) =>
    apiClient.post<{ serviceRequest: ServiceRequest }>('/service-requests', {
      body: payload,
    }),
  uploadAttachment: (requestId: string, file: { uri: string; name: string; mimeType: string }) => {
    const body = new FormData();
    body.append('file', { uri: file.uri, name: file.name, type: file.mimeType } as never);
    return apiClient.post<{ attachment: ServiceRequestAttachment }>(`/service-requests/${encodeURIComponent(requestId)}/attachments`, { body });
  },
  listAttachments: (requestId: string) => apiClient.get<{ attachments: ServiceRequestAttachment[] }>(`/service-requests/${encodeURIComponent(requestId)}/attachments`),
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
  update: (requestId: string, body: { status: 'closed' }) =>
    apiClient.patch<{ serviceRequest: ServiceRequest }>(
      `/service-requests/${encodeURIComponent(requestId)}`,
      { body },
    ),
  listQuotes: (
    requestId: string,
    { page = 1, limit = 100, signal }: ListQuotesOptions = {},
  ) =>
    apiClient.get<QuotesResponse>(
      `/service-requests/${encodeURIComponent(requestId)}/quotes`,
      { query: { page, limit }, signal },
    ),
  createQuote: (requestId: string, body: CreateQuotePayload) =>
    apiClient.post<{ quote: Quote }>(
      `/service-requests/${encodeURIComponent(requestId)}/quotes`,
      { body },
    ),
  getQuote: (quoteId: string, signal?: AbortSignal) =>
    apiClient.get<{ quote: Quote }>(`/quotes/${encodeURIComponent(quoteId)}`, {
      signal,
    }),
  updateQuote: (quoteId: string, status: 'accepted' | 'rejected') =>
    apiClient.patch<{ quote: Quote }>(
      `/quotes/${encodeURIComponent(quoteId)}`,
      { body: { status } },
    ),
  withdrawQuote: (quoteId: string) =>
    apiClient.patch<{ quote: Quote }>(
      `/quotes/${encodeURIComponent(quoteId)}`,
      { body: { status: 'withdrawn' } },
    ),
};
