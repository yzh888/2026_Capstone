import { apiRequest } from './client';
import type { SearchResponse } from '../types/api';

export interface SearchQuery {
  q?: string;
  categoryId?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  page?: number;
  limit?: number;
}

function appendParam(params: URLSearchParams, key: string, value: string | number | undefined) {
  if (value !== undefined && value !== '') params.set(key, String(value));
}

export const searchApi = {
  search(query: SearchQuery, signal?: AbortSignal) {
    const params = new URLSearchParams();
    appendParam(params, 'q', query.q);
    appendParam(params, 'categoryId', query.categoryId);
    appendParam(params, 'lat', query.lat);
    appendParam(params, 'lng', query.lng);
    appendParam(params, 'radiusKm', query.radiusKm);
    appendParam(params, 'page', query.page);
    appendParam(params, 'limit', query.limit);

    const queryString = params.toString();
    return apiRequest<SearchResponse>(`/search${queryString ? `?${queryString}` : ''}`, { signal }, false);
  },
};
