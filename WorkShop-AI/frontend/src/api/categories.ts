import { apiRequest } from './client';
import type { CategoriesResponse } from '../types/api';

export const categoriesApi = {
  list(signal?: AbortSignal) {
    return apiRequest<CategoriesResponse>('/categories?active=true&limit=100', { signal }, false);
  },
};
