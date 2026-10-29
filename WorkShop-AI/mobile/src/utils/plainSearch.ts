import { parseSupportedCurrency, regionCurrency } from './currencies';
import type { SearchQuery, SearchLocation, SearchRouteParams } from '@/src/types/search';

export const searchSorts = ['newest', 'price_asc', 'price_desc', 'rating_desc', 'distance_asc'] as const;

function numberInRange(value: string | undefined, min: number, max: number, integer = false) {
  if (!value?.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max && (!integer || Number.isSafeInteger(parsed)) ? parsed : undefined;
}

export function validSearchDate(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value) ? value : undefined;
}

export function queryFromSearchValues(values: Record<string, string | undefined>): SearchQuery {
  const lat = numberInRange(values.lat, -90, 90);
  const lng = numberInRange(values.lng, -180, 180);
  const hasCoordinates = lat !== undefined && lng !== undefined;
  const minPrice = numberInRange(values.minPrice, 0, Number.MAX_SAFE_INTEGER, true);
  const maximum = numberInRange(values.maxPrice, 0, Number.MAX_SAFE_INTEGER, true);
  const availableOn = validSearchDate(values.availableOn);
  const sort = searchSorts.find(value => value === values.sort);
  return {
    q: values.q?.trim().slice(0, 200) || undefined,
    categoryId: values.categoryId?.trim() || undefined,
    lat: hasCoordinates ? lat : undefined,
    lng: hasCoordinates ? lng : undefined,
    radiusKm: hasCoordinates ? numberInRange(values.radiusKm, Number.MIN_VALUE, 10000) : undefined,
    minPrice,
    currency: parseSupportedCurrency(values.currency) ?? regionCurrency(),
    maxPrice: maximum !== undefined && (minPrice === undefined || maximum >= minPrice) ? maximum : undefined,
    minRating: numberInRange(values.minRating, 0, 5),
    availableOn,
    availableTime: availableOn && /^([01]\d|2[0-3]):[0-5]\d$/.test(values.availableTime ?? '') ? values.availableTime : undefined,
    verificationStatus: values.verificationStatus === 'verified' ? 'verified' : undefined,
    sort: sort === 'distance_asc' && !hasCoordinates ? undefined : sort,
    page: numberInRange(values.page, 1, Number.MAX_SAFE_INTEGER, true),
    limit: numberInRange(values.limit, 1, 100, true),
  };
}

// Whitelist the existing ordinary-search contract. Conversation and pricing state never travels with it.
export function cleanSearchValues(values: Record<string, string | undefined>): Record<string, string> {
  const query = queryFromSearchValues(values);
  const clean: Record<string, string> = {};
  Object.entries(query).forEach(([key, value]) => { if (value !== undefined) clean[key] = String(value); });
  if (query.lat !== undefined && query.lng !== undefined && values.location?.trim()) clean.location = values.location.trim();
  return clean;
}

export function searchLocationFromParams(params: SearchRouteParams): SearchLocation | null {
  const query = queryFromSearchValues(params);
  return params.location && query.lat !== undefined && query.lng !== undefined
    ? { label: params.location, latitude: query.lat, longitude: query.lng } : null;
}
export function routeSearchParams(raw: Record<string, string | string[] | undefined>): SearchRouteParams {
  return cleanSearchValues(Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value])));
}
