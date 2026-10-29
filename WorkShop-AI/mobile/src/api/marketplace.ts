import { API_BASE_URL, apiClient } from '@/src/api/client';
import type {
  Availability,
  Credential,
  PortfolioItem,
  ProviderDetailData,
  ProviderProfile,
  Review,
  Service,
  ServiceArea,
} from '@/src/types/marketplace';
import type { Category, Pagination } from '@/src/types/search';
import type { Location } from '@/src/types/serviceRequests';

const publicGet = <T>(path: string, signal?: AbortSignal) =>
  apiClient.get<T>(path, { authenticated: false, signal });

export const marketplaceApi = {
  currentProvider: (signal?: AbortSignal) =>
    apiClient.get<{ provider: ProviderProfile }>('/providers/me', { signal }),
  provider: (providerId: string, signal?: AbortSignal) =>
    publicGet<{ provider: ProviderProfile }>(`/providers/${providerId}`, signal),
  services: (providerId: string, signal?: AbortSignal) =>
    publicGet<{ services: Service[]; pagination: Pagination }>(
      `/services?providerId=${encodeURIComponent(providerId)}&status=active&limit=50`,
      signal,
    ),
  categories: (signal?: AbortSignal) =>
    publicGet<{ categories: Category[]; pagination: Pagination }>(
      '/categories?active=true&limit=100',
      signal,
    ),
  serviceAreas: (providerId: string, signal?: AbortSignal) =>
    publicGet<{ serviceAreas: ServiceArea[]; pagination: Pagination }>(
      `/providers/${providerId}/service-areas?limit=50`,
      signal,
    ),
  availability: (providerId: string, signal?: AbortSignal) =>
    publicGet<{ availability: Availability[]; pagination: Pagination }>(
      `/providers/${providerId}/availability?limit=50`,
      signal,
    ),
  portfolio: (providerId: string, signal?: AbortSignal) =>
    publicGet<{ items: PortfolioItem[]; pagination: Pagination }>(
      `/providers/${providerId}/portfolio?limit=50`,
      signal,
    ),
  credentials: (providerId: string, signal?: AbortSignal) =>
    publicGet<{ credentials: Credential[]; pagination: Pagination }>(
      `/providers/${providerId}/credentials?limit=50`,
      signal,
    ),
  reviews: (providerId: string, signal?: AbortSignal) =>
    publicGet<{ reviews: Review[]; pagination: Pagination }>(
      `/providers/${providerId}/reviews?limit=10`,
      signal,
    ),
  resolveLocation: (selectionToken: string, signal?: AbortSignal) =>
    apiClient.post<{ location: Location; created: boolean }>('/locations/resolve', {
      body: { selectionToken },
      signal,
    }),
  locations: (signal?: AbortSignal) =>
    publicGet<{ locations: Location[]; pagination: Pagination }>(
      '/locations?limit=100',
      signal,
    ),
};

export async function loadProviderDetail(
  providerId: string,
  signal?: AbortSignal,
): Promise<ProviderDetailData> {
  const { provider } = await marketplaceApi.provider(providerId, signal);
  const [services, categories, serviceAreas, availability, portfolio, credentials, reviews] = await Promise.allSettled([
    marketplaceApi.services(providerId, signal),
    marketplaceApi.categories(signal),
    marketplaceApi.serviceAreas(providerId, signal),
    marketplaceApi.availability(providerId, signal),
    marketplaceApi.portfolio(providerId, signal),
    marketplaceApi.credentials(providerId, signal),
    marketplaceApi.reviews(providerId, signal),
  ] as const);

  if (signal?.aborted) {
    const abortError = new Error('Aborted');
    abortError.name = 'AbortError';
    throw abortError;
  }

  // Section ids; the screen shows a translated name for each one.
  const unavailableSections: string[] = [];
  const read = <T>(result: PromiseSettledResult<T>, section: string): T | null => {
    if (result.status === 'fulfilled') return result.value;
    unavailableSections.push(section);
    return null;
  };

  return {
    provider,
    services: read(services, 'services')?.services ?? [],
    categories: read(categories, 'categories')?.categories ?? [],
    serviceAreas: read(serviceAreas, 'serviceAreas')?.serviceAreas ?? [],
    availability: read(availability, 'availability')?.availability ?? [],
    portfolio: read(portfolio, 'portfolio')?.items ?? [],
    credentials: read(credentials, 'credentials')?.credentials ?? [],
    reviews: read(reviews, 'reviews')?.reviews ?? [],
    unavailableSections,
  };
}

export function resolvePublicMediaUrl(url: string | null) {
  if (!url) return null;
  const apiOrigin = API_BASE_URL.replace(/\/api\/v1\/?$/, '');
  return url.replace(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/, apiOrigin);
}
