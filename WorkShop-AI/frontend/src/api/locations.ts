import { apiRequest } from './client';
import type { LocationsResponse } from '../types/api';

export const locationsApi = {
  list(signal?: AbortSignal) {
    return apiRequest<LocationsResponse>('/locations?limit=100', { signal }, false);
  },
};
