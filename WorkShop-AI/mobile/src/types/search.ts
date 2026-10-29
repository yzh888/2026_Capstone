export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Category {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  isActive: boolean;
}

export interface SearchLocation {
  placeId?: string;
  label: string;
  latitude: number;
  longitude: number;
}

export interface LocationSuggestion extends SearchLocation {
  placeId: string;
  mainText: string;
  secondaryText: string;
  resultType: string | null;
  // Opaque, short-lived proof of the selected place; sent back unchanged.
  selectionToken: string;
}

export type SearchSort =
  | 'newest'
  | 'price_asc'
  | 'price_desc'
  | 'rating_desc'
  | 'distance_asc';

export type SearchSource = 'ai' | 'database';

export interface SearchQuery {
  q?: string;
  categoryId?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  minPrice?: number;
  maxPrice?: number;
  // Price filters, price sorting and AI budgets compare amounts in this currency only.
  currency?: string;
  minRating?: number;
  availableOn?: string;
  availableTime?: string;
  verificationStatus?: 'verified';
  sort?: SearchSort;
  page?: number;
  limit?: number;
}

export interface SearchResult {
  serviceId: string;
  title: string;
  description: string;
  priceMinor: number;
  currency: string;
  categoryId: string;
  categoryName: string;
  providerId: string;
  businessName: string;
  ratingAverage: number;
  ratingCount: number;
  verificationStatus: string;
  distanceKm: number | null;
  matchedLocation?: {
    district?: string | null;
    city?: string | null;
  } | null;
  createdAt: string;
  skills?: string[];
  categorySlug?: string;
  rank?: number;
  finalScore?: number;
  rankingReasons?: string[];
  rankingReasonCodes?: ServerTextCode[];
}

/** A stable code (with values) for server text, so it can be shown in the user's language. */
export interface ServerTextCode {
  code: string | null;
  params?: Record<string, number | string>;
}

export interface SuggestedSearch {
  code?: string;
  label: string;
  query: string;
}

export interface SearchResponse {
  results: SearchResult[];
  pagination: Pagination;
}

export interface RecommendationResponse extends SearchResponse {
  requestId: string;
  userId: string | null;
  recommendationMethod: 'ai_v2';
  needsClarification: boolean;
  messageCode?: string;
  message: string;
  clarificationQuestion: string | null;
  clarificationQuestionCode?: string | null;
  suggestedQueries: SuggestedSearch[];
  semanticConfidence?: number;
  parsedRequest: {
    categorySlug: string | null;
    categoryMethod:
      | 'rule_or_explicit'
      | 'ai_fallback'
      | 'semantic_global_fallback';
    semanticInferredCategorySlug?: string | null;
    preferredDate: string | null;
    preferredTime: string | null;
    urgency: string;
    budgetMinMinor: number | null;
    budgetMaxMinor: number | null;
  };
}

export type SearchRouteParams = {
  q?: string;
  categoryId?: string;
  location?: string;
  lat?: string;
  lng?: string;
  radiusKm?: string;
  minPrice?: string;
  maxPrice?: string;
  currency?: string;
  minRating?: string;
  availableOn?: string;
  availableTime?: string;
  verificationStatus?: string;
  sort?: string;
  page?: string;
  limit?: string;
};
