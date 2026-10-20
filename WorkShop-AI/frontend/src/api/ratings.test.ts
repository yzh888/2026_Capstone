import { beforeEach, expect, it, vi } from 'vitest';
import { apiRequest } from './client';
import { ratingsApi } from './ratings';
import { dimensions, emptyRatings, validRatings, statusLabel } from '../types/ratings';
vi.mock('./client', () => ({ apiRequest: vi.fn() }));
beforeEach(() => vi.clearAllMocks());
it('uses public summary/trust reads and authenticated booking reads with cancellation on Web', () => {
  const signal = new AbortController().signal;
  ratingsApi.summary('p/id', signal); ratingsApi.trust('p/id', signal); ratingsApi.booking('b/id', signal);
  expect(apiRequest).toHaveBeenNthCalledWith(1, '/providers/p%2Fid/rating-summary', { signal, cache: 'no-store' }, false);
  expect(apiRequest).toHaveBeenNthCalledWith(2, '/providers/p%2Fid/trust-score', { signal, cache: 'no-store' }, false);
  expect(apiRequest).toHaveBeenNthCalledWith(3, '/bookings/b%2Fid/reviews', { signal, cache: 'no-store' }, true);
});
it('serializes only the existing review contract', () => {
  const body = { overallRating: 5, serviceQualityRating: 4, communicationRating: 3, priceSatisfactionRating: 2, punctualityRating: 1, reviewText: null };
  ratingsApi.create('b/id', body);
  expect(apiRequest).toHaveBeenCalledWith('/bookings/b%2Fid/reviews', { method: 'POST', body: JSON.stringify(body) });
  expect(validRatings(body)).toBe(true);
  expect(validRatings(emptyRatings)).toBe(false);
  expect(dimensions).toHaveLength(5);
  expect(statusLabel('verified')).toBe('Verified');
  expect(statusLabel('final')).toBe('Final');
  expect(statusLabel(null)).toBe('Unavailable');
});
