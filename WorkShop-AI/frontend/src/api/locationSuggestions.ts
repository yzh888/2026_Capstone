import { apiRequest } from './client';
import type { LocationSuggestionsResponse } from '../types/api';

export const locationSuggestionsApi = {
  list(query: string, signal?: AbortSignal) {
    const params = new URLSearchParams({ q: query });
    return apiRequest<LocationSuggestionsResponse>(
      `/location-suggestions?${params.toString()}`,
      { signal },
      false,
    );
  },
};