import type { SearchResponse, SearchResult } from '../types/api';

interface SearchComparisonSession {
  response: SearchResponse;
  selectedServiceIds: string[];
  scrollY: number;
}

const sessions = new Map<string, SearchComparisonSession>();

export function cachedSearchResponse(contextKey: string) {
  return sessions.get(contextKey)?.response ?? null;
}

export function cacheSearchResponse(contextKey: string, response: SearchResponse) {
  const existing = sessions.get(contextKey);
  sessions.set(contextKey, {
    response,
    selectedServiceIds: existing?.selectedServiceIds ?? [],
    scrollY: existing?.scrollY ?? 0,
  });
}

export function selectedComparisonServices(contextKey: string): SearchResult[] {
  const session = sessions.get(contextKey);
  if (!session) return [];
  const byId = new Map(session.response.results.map((result) => [result.serviceId, result]));
  const validIds = session.selectedServiceIds.filter((id) => byId.has(id));
  if (validIds.length !== session.selectedServiceIds.length) {
    session.selectedServiceIds = validIds;
  }
  return validIds.flatMap((id) => {
    const result = byId.get(id);
    return result ? [result] : [];
  });
}

export function comparisonSelectionIds(contextKey: string) {
  return sessions.get(contextKey)?.selectedServiceIds ?? [];
}

export function setComparisonSelection(contextKey: string, serviceIds: string[]) {
  const session = sessions.get(contextKey);
  if (!session) return;
  session.selectedServiceIds = serviceIds.slice(0, 3);
}

export function setComparisonScroll(contextKey: string, scrollY: number) {
  const session = sessions.get(contextKey);
  if (session) session.scrollY = scrollY;
}

export function comparisonScroll(contextKey: string) {
  return sessions.get(contextKey)?.scrollY ?? 0;
}
