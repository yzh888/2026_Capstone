import { apiRequest } from './client';
import type { SearchResponse } from '../types/api';

export interface SearchQuery {
  q?: string;
  categoryId?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  minPrice?: number;
  maxPrice?: number;
  // Price filters and price sorting compare amounts in this currency only.
  currency?: string;
  minRating?: number;
  availableOn?: string;
  availableTime?: string;
  verificationStatus?: string;
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'rating_desc' | 'distance_asc';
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
    appendParam(params, 'minPrice', query.minPrice);
    appendParam(params, 'maxPrice', query.maxPrice);
    appendParam(params, 'currency', query.currency);
    appendParam(params, 'minRating', query.minRating);
    appendParam(params, 'availableOn', query.availableOn);
    appendParam(params, 'availableTime', query.availableTime);
    appendParam(params, 'verificationStatus', query.verificationStatus);
    appendParam(params, 'sort', query.sort);
    appendParam(params, 'page', query.page);
    appendParam(params, 'limit', query.limit);

    const queryString = params.toString();
    return apiRequest<SearchResponse>(`/search${queryString ? `?${queryString}` : ''}`, { signal }, false);
  },
};
