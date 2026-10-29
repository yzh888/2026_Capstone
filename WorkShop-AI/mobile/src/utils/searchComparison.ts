import { clearSearchConditions } from './searchNavigation';
import type { SearchLoadResult } from '@/src/api/search';
import type { SearchResult } from '@/src/types/search';

// Search caches and comparison selection deliberately have independent lifetimes.
const sessions = new Map<string, SearchLoadResult>();
const scrollPositions = new Map<string, number>();
const knownServices = new Map<string, SearchResult>();
let selection: SearchResult[] = [];
const listeners = new Set<() => void>();
export function subscribeComparison(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function cacheSearchResult(contextKey: string, response: SearchLoadResult) {
  if (response.source === 'database' && !('recommendationMethod' in response.response)) sessions.set(`ordinary:v1:${contextKey}`, response);
  for (const service of response.response.results) knownServices.set(service.serviceId, service);
}
export function cachedSearchResult(contextKey: string) { return sessions.get(`ordinary:v1:${contextKey}`) ?? null; }
export function selectedComparisonServices(_contextKey?: string): SearchResult[] { return selection; }
export function comparisonSelectionIds(_contextKey?: string) { return selection.map(service => service.serviceId); }
export function setComparisonSelection(_contextKey: string, ids: string[]) {
  const available = new Map([...knownServices, ...selection.map(service => [service.serviceId, service] as const)]);
  selection = [...new Set(ids)].flatMap(id => { const service = available.get(id); return service ? [service] : []; }).slice(0, 3);
  listeners.forEach(listener => listener());
}
export function clearComparisonSession() {
  clearSearchConditions();
  selection = []; knownServices.clear(); sessions.clear(); scrollPositions.clear();
  listeners.forEach(listener => listener());
}
export function setComparisonScroll(contextKey: string, y: number) { scrollPositions.set(contextKey, y); }
export function comparisonScroll(contextKey: string) { return scrollPositions.get(contextKey) ?? 0; }
