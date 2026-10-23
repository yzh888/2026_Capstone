import { beforeEach, expect, it, vi } from 'vitest';
import { apiRequest } from './client';
import { ratingsApi } from './ratings';
import { dimensions, emptyRatings, validRatings, statusLabel } from '../types/ratings';
import { apiClient } from '../../../mobile/src/api/client';
import { ratingsApi as nativeApi } from '../../../mobile/src/api/ratings';
import * as nativeRatings from '../../../mobile/src/types/ratings';
vi.mock('./client', () => ({ apiRequest: vi.fn() }));
vi.mock('../../../mobile/src/api/client', () => ({ apiClient: { getFresh: vi.fn(), post: vi.fn() } }));
beforeEach(() => vi.clearAllMocks());
it('uses public summary/trust reads and authenticated booking reads with cancellation on Web', () => {
  const signal = new AbortController().signal;
  ratingsApi.summary('p/id', signal); ratingsApi.trust('p/id', signal); ratingsApi.booking('b/id', signal);
  expect(apiRequest).toHaveBeenNthCalledWith(1, '/providers/p%2Fid/rating-summary', { signal, cache: 'no-store' }, false);
  expect(apiRequest).toHaveBeenNthCalledWith(2, '/providers/p%2Fid/trust-score', { signal, cache: 'no-store' }, false);
  expect(apiRequest).toHaveBeenNthCalledWith(3, '/bookings/b%2Fid/reviews', { signal, cache: 'no-store' }, true);
});
it('uses public fresh reads and authenticated booking reads on Mobile', () => {
  const signal = new AbortController().signal;
  nativeApi.summary('p/id', signal); nativeApi.trust('p/id', signal); nativeApi.booking('b/id', signal);
  expect(apiClient.getFresh).toHaveBeenNthCalledWith(1, '/providers/p%2Fid/rating-summary', { signal, authenticated: false });
  expect(apiClient.getFresh).toHaveBeenNthCalledWith(2, '/providers/p%2Fid/trust-score', { signal, authenticated: false });
  expect(apiClient.getFresh).toHaveBeenNthCalledWith(3, '/bookings/b%2Fid/reviews', { signal, authenticated: true });
});
it('serializes only the existing review contract on both platforms', () => {
  const body = { overallRating: 5, serviceQualityRating: 4, communicationRating: 3, priceSatisfactionRating: 2, punctualityRating: 1, reviewText: null };
  ratingsApi.create('b/id', body); nativeApi.create('b/id', body);
  expect(apiRequest).toHaveBeenCalledWith('/bookings/b%2Fid/reviews', { method: 'POST', body: JSON.stringify(body) });
  expect(apiClient.post).toHaveBeenCalledWith('/bookings/b%2Fid/reviews', { body });
  for (const helpers of [{ dimensions, emptyRatings, validRatings, statusLabel }, nativeRatings]) {
    expect(helpers.validRatings(body)).toBe(true);
    expect(helpers.validRatings(helpers.emptyRatings)).toBe(false);
    expect(helpers.dimensions).toHaveLength(5);
    expect(helpers.statusLabel('verified')).toBe('Verified');
    expect(helpers.statusLabel('final')).toBe('Final');
    expect(helpers.statusLabel(null)).toBe('Unavailable');
  }
});
