import { apiRequest } from './client';
import type { CreateProviderRequest, ProviderProfile } from '../types/api';

export const providerApi = {
  createProfile: (payload: CreateProviderRequest) => apiRequest<{ provider: ProviderProfile }>(
    '/providers',
    { method: 'POST', body: JSON.stringify(payload) },
  ),
};
