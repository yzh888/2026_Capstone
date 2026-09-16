import type { SearchLocation } from '../types/api';

function parseCoordinate(rawValue: string | null, minimum: number, maximum: number) {
  if (rawValue === null || rawValue === '') {
    return null;
  }
  const value = Number(rawValue);
  if (!Number.isFinite(value) || value < minimum || value > maximum) {
    return null;
  }
  return value;
}

export function searchLocationFromParams(params: URLSearchParams): SearchLocation | null {
  const label = params.get('location')?.trim() || '';
  const latitude = parseCoordinate(params.get('lat'), -90, 90);
  const longitude = parseCoordinate(params.get('lng'), -180, 180);
  if (!label || latitude === null || longitude === null) {
    return null;
  }
  return {
    label,
    latitude,
    longitude,
  };
}