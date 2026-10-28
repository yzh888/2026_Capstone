import { apiRequest } from './client';
import type { LocationsResponse, ResolveLocationResponse } from '../types/api';

export const locationsApi = {
  list(signal?: AbortSignal) {
    return apiRequest<LocationsResponse>('/locations?limit=100', { signal }, false);
  },
  resolve(selectionToken: string, signal?: AbortSignal) {
    return apiRequest<ResolveLocationResponse>('/locations/resolve', {
      method: 'POST',
      signal,
      body: JSON.stringify({ selectionToken }),
    });
  },
};
