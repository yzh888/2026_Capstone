import { apiClient, type QueryParams } from '@/src/api/client';
import type {
  Category,
  LocationSuggestion,
  SearchQuery,
  SearchResponse,
} from '@/src/types/search';

interface CategoriesResponse {
  categories: Category[];
}

interface LocationSuggestionsResponse {
  suggestions: LocationSuggestion[];
}

export interface SearchLoadResult {
  response: SearchResponse;
  source: 'database';
}

export const searchApi = {
  categories: (signal?: AbortSignal) =>
    apiClient.get<CategoriesResponse>('/categories', {
      authenticated: false,
      query: { limit: 100 },
      signal,
    }),
  locationSuggestions: (q: string, signal?: AbortSignal, scope?: 'service_area') =>
    apiClient.get<LocationSuggestionsResponse>('/location-suggestions', {
      authenticated: false,
      query: scope ? { q, scope } : { q },
      signal,
    }),
  search: (query: SearchQuery, signal?: AbortSignal) =>
    apiClient.get<SearchResponse>('/search', {
      authenticated: false,
      query: query as QueryParams,
      signal,
    }),
};
