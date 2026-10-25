import { apiRequest } from './client';
import type {
  CreateServiceRequestPayload,
  CreateQuotePayload,
  QuotesResponse,
  Quote,
  ReferenceRequest,
  ReferenceRequestsResponse,
  ServiceRequest,
  ServiceRequestStatus,
  ServiceRequestsResponse,
  UpdateQuotePayload,
  ServiceRequestAttachment,
  DeclineProviderResponsePayload,
  InformationRequestResponse,
} from '../types/api';

export const serviceRequestsApi = {
  create(payload: CreateServiceRequestPayload) {
    return apiRequest<{ serviceRequest: ServiceRequest }>('/service-requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  uploadAttachment(id: string, file: File) {
    const body = new FormData(); body.append('file', file);
    return apiRequest<{ attachment: ServiceRequestAttachment }>(`/service-requests/${encodeURIComponent(id)}/attachments`, { method: 'POST', body });
  },
  listAttachments(id: string) {
    return apiRequest<{ attachments: ServiceRequestAttachment[] }>(`/service-requests/${encodeURIComponent(id)}/attachments`);
  },

  list(page = 1, limit = 20, status?: ServiceRequestStatus, excludeStatus?: ServiceRequestStatus) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) query.set('status', status);
    if (excludeStatus) query.set('excludeStatus', excludeStatus);
    return apiRequest<ServiceRequestsResponse>(`/service-requests?${query}`);
  },

  get(id: string) {
    return apiRequest<{ serviceRequest: ServiceRequest }>(`/service-requests/${id}`);
  },

  update(id: string, payload: { status: 'open' | 'cancelled' | 'closed' }) {
    return apiRequest<{ serviceRequest: ServiceRequest }>(`/service-requests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  updateProviderResponse(id: string, payload: DeclineProviderResponsePayload) {
    return apiRequest<{ serviceRequest: ServiceRequest }>(
      `/service-requests/${encodeURIComponent(id)}/provider-response`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
  },

  requestInformation(id: string, message: string) {
    return apiRequest<InformationRequestResponse>(
      `/service-requests/${encodeURIComponent(id)}/information-requests`,
      { method: 'POST', body: JSON.stringify({ message }) },
    );
  },

  listQuotes(id: string, page = 1, limit = 1) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    return apiRequest<QuotesResponse>(`/service-requests/${id}/quotes?${query}`);
  },

  createQuote(id: string, payload: CreateQuotePayload) {
    return apiRequest<{ quote: Quote }>(`/service-requests/${id}/quotes`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateQuote(id: string, payload: UpdateQuotePayload) {
    return apiRequest<{ quote: Quote }>(`/quotes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  withdrawQuote(id: string) {
    return serviceRequestsApi.updateQuote(id, { status: 'withdrawn' });
  },

  acceptQuote(id: string) {
    return serviceRequestsApi.updateQuote(id, { status: 'accepted' });
  },

  rejectQuote(id: string) {
    return serviceRequestsApi.updateQuote(id, { status: 'rejected' });
  },

  createReferenceRequest(requestId: string, message?: string) {
    return apiRequest<{ referenceRequest: ReferenceRequest }>(
      `/service-requests/${encodeURIComponent(requestId)}/reference-requests`,
      {
        method: 'POST',
        body: JSON.stringify(message ? { message } : {}),
      },
    );
  },

  listReferenceRequests(scope: 'sent' | 'received', page = 1, limit = 20) {
    const query = new URLSearchParams({ scope, page: String(page), limit: String(limit) });
    return apiRequest<ReferenceRequestsResponse>(`/reference-requests?${query}`);
  },

  decideReferenceRequest(id: string, decision: 'accepted' | 'declined') {
    return apiRequest<{ referenceRequest: ReferenceRequest }>(
      `/reference-requests/${encodeURIComponent(id)}/decision`,
      { method: 'PATCH', body: JSON.stringify({ decision }) },
    );
  },

  respondReferenceRequest(id: string, responseText: string) {
    return apiRequest<{ referenceRequest: ReferenceRequest }>(
      `/reference-requests/${encodeURIComponent(id)}/response`,
      { method: 'POST', body: JSON.stringify({ responseText }) },
    );
  },
};
