import { apiRequest } from './client';
import type { RecommendationResponse } from '../types/api';

export interface RecommendationQuery {
  text: string;
  categorySlug?: string;

  latitude: number;
  longitude: number;
  radiusKm?: number;

  budgetMinMinor?: number;
  budgetMaxMinor?: number;

  preferredDate?: string;
  preferredTime?: string;

  urgency?: 'low' | 'normal' | 'high';

  k?: number;
  requireAvailability?: boolean;
}

export const recommendationApi = {
  recommend(
    query: RecommendationQuery,
    signal?: AbortSignal,
  ) {
    return apiRequest<RecommendationResponse>(
      '/recommendations',
      {
        method: 'POST',
        body: JSON.stringify(query),
        signal,
      },
      false,
    );
  },
};