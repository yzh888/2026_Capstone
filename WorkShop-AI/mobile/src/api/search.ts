import { apiClient, type QueryParams } from '@/src/api/client';
import type {
  Category,
  LocationSuggestion,
  RecommendationResponse,
  SearchQuery,
  SearchResponse,
  SearchSource,
} from '@/src/types/search';

interface CategoriesResponse {
  categories: Category[];
}

interface LocationSuggestionsResponse {
  suggestions: LocationSuggestion[];
}

export interface SearchLoadResult {
  response: SearchResponse | RecommendationResponse;
  source: SearchSource;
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
  recommend: (query: SearchQuery, categorySlug: string | undefined, signal?: AbortSignal) =>
    apiClient.post<RecommendationResponse>('/recommendations', {
      authenticated: false,
      body: {
        text: query.q || categorySlug,
        categorySlug,
        latitude: query.lat,
        longitude: query.lng,
        radiusKm: query.radiusKm,
        budgetMinMinor: query.minPrice,
        budgetMaxMinor: query.maxPrice,
        currency: query.currency,
        preferredDate: query.availableOn,
        preferredTime: query.availableTime,
        urgency: 'normal',
        k: 40,
        requireAvailability: query.availableOn !== undefined,
      },
      signal,
    }),
};

export async function searchWithWebBehavior(
  query: SearchQuery,
  categories: Category[],
  signal?: AbortSignal,
): Promise<SearchLoadResult> {
  const selectedCategory = categories.find((category) => category.id === query.categoryId);
  const hasCoordinates = query.lat !== undefined && query.lng !== undefined;
  const hasUnsupportedAiFilters =
    query.minRating !== undefined ||
    query.verificationStatus !== undefined ||
    (query.sort !== undefined && query.sort !== 'newest') ||
    (query.page ?? 1) > 1;
  const canUseAi =
    Boolean(query.q || selectedCategory?.name) &&
    hasCoordinates &&
    !hasUnsupportedAiFilters &&
    (query.categoryId === undefined || selectedCategory !== undefined);

  if (canUseAi) {
    try {
      return {
        response: await searchApi.recommend(
          { ...query, q: query.q || selectedCategory?.name },
          selectedCategory?.slug,
          signal,
        ),
        source: 'ai',
      };
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error;
      console.warn('AI recommendation unavailable; falling back to database search.', error);
    }
  }

  return {
    response: await searchApi.search(query, signal),
    source: 'database',
  };
}
