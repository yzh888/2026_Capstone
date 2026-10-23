import { apiRequest } from './client';
import type {
  AdminCustomerListQuery,
  AdminCustomerResponse,
  AdminCustomersResponse,
  UpdateAdminCustomerStatusRequest,
} from '../types/api';

type AdminCustomerListOptions = AdminCustomerListQuery & {
  signal?: AbortSignal;
};

export const adminCustomerApi = {
  list: ({
    page = 1,
    limit = 20,
    status,
    q,
    signal,
  }: AdminCustomerListOptions = {}) => {
    const query = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    if (status) query.set('status', status);
    if (q) query.set('q', q);

    return apiRequest<AdminCustomersResponse>(
      `/admin/customers?${query}`,
      { signal },
    );
  },

  get: (customerId: string, signal?: AbortSignal) =>
    apiRequest<AdminCustomerResponse>(
      `/admin/customers/${encodeURIComponent(customerId)}`,
      { signal },
    ),

  updateStatus: (
    customerId: string,
    payload: UpdateAdminCustomerStatusRequest,
  ) =>
    apiRequest<AdminCustomerResponse>(
      `/admin/customers/${encodeURIComponent(customerId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),
};
