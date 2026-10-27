import { apiRequest } from './client';
import type { LocationSuggestionsResponse } from '../types/api';

export const locationSuggestionsApi = {
  list(query: string, signal?: AbortSignal, scope?: 'service_area') {
    const params = new URLSearchParams({ q: query });
    if (scope) params.set('scope', scope);
    return apiRequest<LocationSuggestionsResponse>(
      `/location-suggestions?${params.toString()}`,
      { signal },
      false,
    );
  },
};