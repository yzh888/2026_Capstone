import { describe, expect, it } from 'vitest';
import type { SearchResponse } from '../types/api';
import {
  cacheSearchResponse,
  cachedSearchResponse,
  selectedComparisonServices,
  setComparisonSelection,
} from './searchComparison';

const response: SearchResponse = {
  pagination: { page: 1, limit: 10, total: 2, totalPages: 1 },
  results: [
    { serviceId: 'one', title: 'One', description: '', priceMinor: 100, currency: 'AUD', categoryId: 'c', categoryName: 'Cleaning', providerId: 'p1', businessName: 'One Co', ratingAverage: 4.5, ratingCount: 2, verificationStatus: 'verified', distanceKm: 1, createdAt: '2026-01-01' },
    { serviceId: 'two', title: 'Two', description: '', priceMinor: 200, currency: 'AUD', categoryId: 'c', categoryName: 'Cleaning', providerId: 'p2', businessName: 'Two Co', ratingAverage: 0, ratingCount: 0, verificationStatus: 'pending', distanceKm: null, createdAt: '2026-01-01' },
  ],
};

describe('search comparison session', () => {
  it('uses the existing response and removes selections not present in it', () => {
    const context = 'comparison-test-context';
    cacheSearchResponse(context, response);
    setComparisonSelection(context, ['two', 'missing', 'one']);

    expect(cachedSearchResponse(context)).toBe(response);
    expect(selectedComparisonServices(context).map((service) => service.serviceId)).toEqual(['two', 'one']);
  });
});
