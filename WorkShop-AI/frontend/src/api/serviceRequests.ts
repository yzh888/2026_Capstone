import { apiRequest } from './client';
import type {
  CreateServiceRequestPayload,
  CreateQuotePayload,
  QuotesResponse,
  Quote,
  ServiceRequest,
  ServiceRequestStatus,
  ServiceRequestsResponse,
  UpdateQuotePayload,
  ServiceRequestAttachment,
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

  list(page = 1, limit = 20, status?: ServiceRequestStatus) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) query.set('status', status);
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
};
