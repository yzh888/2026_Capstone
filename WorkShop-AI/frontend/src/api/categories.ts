import { apiRequest } from './client';
import type { CategoriesResponse, Category } from '../types/api';

export const categoriesApi = {
  list(signal?: AbortSignal) {
    return apiRequest<CategoriesResponse>('/categories?active=true&limit=100', { signal }, false);
  },
  get(id: string, signal?: AbortSignal) {
    return apiRequest<{ category: Category }>(`/categories/${encodeURIComponent(id)}`, { signal }, false);
  },
};
