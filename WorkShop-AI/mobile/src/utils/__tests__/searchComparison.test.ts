import type { SearchResponse } from '../../types/search';
import {
  clearComparisonSession,
  comparisonSelectionIds,
  subscribeComparison,
  cacheSearchResult,
  cachedSearchResult,
  selectedComparisonServices,
  setComparisonSelection,
} from '../searchComparison';

const response: SearchResponse = {
  pagination: { page: 1, limit: 10, total: 2, totalPages: 1 },
  results: [
    { serviceId: 'one', title: 'One', description: '', priceMinor: 100, currency: 'AUD', categoryId: 'c', categoryName: 'Cleaning', providerId: 'p1', businessName: 'One Co', ratingAverage: 4.5, ratingCount: 2, verificationStatus: 'verified', distanceKm: 1, createdAt: '2026-01-01' },
    { serviceId: 'two', title: 'Two', description: '', priceMinor: 200, currency: 'AUD', categoryId: 'c', categoryName: 'Cleaning', providerId: 'p2', businessName: 'Two Co', ratingAverage: 0, ratingCount: 0, verificationStatus: 'pending', distanceKm: null, createdAt: '2026-01-01' },
  ],
};

describe('search comparison session', () => {
  beforeEach(clearComparisonSession);
  it('keeps ordered valid selections independently of search context', () => {
    const context = 'comparison-test-context';
    cacheSearchResult(context, { response, source: 'database' } as any);
    setComparisonSelection(context, ['two', 'missing', 'one']);

    expect(cachedSearchResult(context)).toEqual({ response, source: 'database' });
    expect(selectedComparisonServices(context).map((service) => service.serviceId)).toEqual(['two', 'one']);
  });
});

it('preserves snapshots across page, sort, filter, category and new query caches', () => {
 clearComparisonSession();
 cacheSearchResult('page=1', { response, source: 'database' } as any);
 setComparisonSelection('page=1', ['two', 'two', 'one']);
 for (const context of ['page=2', 'sort=price_asc', 'minRating=4', 'categoryId=other', 'q=new']) {
   cacheSearchResult(context, { response: { ...response, results: [] }, source: 'database' } as any);
   expect(selectedComparisonServices(context).map(service => service.serviceId)).toEqual(['two', 'one']);
 }
 expect(selectedComparisonServices()[0].providerId).toBe('p2');
});
it('caps selection, deduplicates, notifies subscribers and clears account data', () => {
 clearComparisonSession();
 cacheSearchResult('a', { response: { ...response, results: Array.from({length: 5}, (_, i) => ({...response.results[0], serviceId: String(i)})) } } as any);
 const notify = jest.fn(); const unsubscribe = subscribeComparison(notify);
 setComparisonSelection('a', ['0','0','1','2','3']);
 expect(comparisonSelectionIds()).toEqual(['0','1','2']);
 setComparisonSelection('elsewhere', ['2','0']);
 expect(comparisonSelectionIds()).toEqual(['2','0']);
 clearComparisonSession();
 expect(selectedComparisonServices()).toEqual([]);
 expect(cachedSearchResult('a')).toBeNull();
 expect(notify).toHaveBeenCalledTimes(3);
 unsubscribe();
});
