import { apiRequest } from './client';
import type { AssistantGuidanceResponse, RecommendationResponse, SemanticPreviewResponse } from '../types/api';

export interface RecommendationQuery {
  text: string;
  categorySlug?: string;

  latitude: number;
  longitude: number;
  radiusKm?: number;

  budgetMinMinor?: number;
  budgetMaxMinor?: number;
  // Currency of the budget; only services in this currency are ranked against it.
  currency?: string;

  preferredDate?: string;
  preferredTime?: string;

  urgency?: 'low' | 'normal' | 'high';

  k?: number;
  requireAvailability?: boolean;
}

export const recommendationApi = {
  preview(text: string, signal?: AbortSignal) {
    return apiRequest<SemanticPreviewResponse>(
      '/recommendations/preview',
      { method: 'POST', body: JSON.stringify({ text }), signal },
      false,
    );
  },

  guide(text: string, signal?: AbortSignal) {
    return apiRequest<AssistantGuidanceResponse>(
      '/recommendations/guide',
      {
        method: 'POST',
        body: JSON.stringify({ text }),
        signal,
      },
      false,
    );
  },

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
