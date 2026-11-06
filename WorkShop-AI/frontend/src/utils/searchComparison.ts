import type { SearchResponse, SearchResult } from '../types/api';

// Search caches and comparison selection deliberately have independent lifetimes.
const sessions = new Map<string, SearchResponse>();
const scrollPositions = new Map<string, number>();
const knownServices = new Map<string, SearchResult>();
let selection: SearchResult[] = [];
const listeners = new Set<() => void>();
export function subscribeComparison(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function cacheSearchResponse(contextKey: string, response: SearchResponse) {
  if (!('recommendationMethod' in response) && !('intent' in response)) sessions.set(`ordinary:v1:${contextKey}`, response);
  for (const service of response.results) knownServices.set(service.serviceId, service);
}
export function cachedSearchResponse(contextKey: string) { return sessions.get(`ordinary:v1:${contextKey}`) ?? null; }
export function selectedComparisonServices(_contextKey?: string): SearchResult[] { return selection; }
export function comparisonSelectionIds(_contextKey?: string) { return selection.map(service => service.serviceId); }
export function setComparisonSelection(_contextKey: string, ids: string[]) {
  const available = new Map([...knownServices, ...selection.map(service => [service.serviceId, service] as const)]);
  selection = [...new Set(ids)].flatMap(id => { const service = available.get(id); return service ? [service] : []; }).slice(0, 3);
  listeners.forEach(listener => listener());
}
export function clearComparisonSession() {
  selection = []; knownServices.clear(); sessions.clear(); scrollPositions.clear();
  listeners.forEach(listener => listener());
}
export function setComparisonScroll(contextKey: string, y: number) { scrollPositions.set(contextKey, y); }
export function comparisonScroll(contextKey: string) { return scrollPositions.get(contextKey) ?? 0; }
