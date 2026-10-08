import type { SearchLoadResult } from '@/src/api/search';
import type { SearchResult } from '@/src/types/search';

interface ComparisonSession {
  result: SearchLoadResult;
  selectedServiceIds: string[];
}

const sessions = new Map<string, ComparisonSession>();

export function cacheSearchResult(contextKey: string, result: SearchLoadResult) {
  const current = sessions.get(contextKey);
  sessions.set(contextKey, {
    result,
    selectedServiceIds: current?.selectedServiceIds ?? [],
  });
}

export function cachedSearchResult(contextKey: string) {
  return sessions.get(contextKey)?.result ?? null;
}

export function comparisonSelectionIds(contextKey: string) {
  return sessions.get(contextKey)?.selectedServiceIds ?? [];
}

export function setComparisonSelection(contextKey: string, serviceIds: string[]) {
  const session = sessions.get(contextKey);
  if (session) session.selectedServiceIds = serviceIds.slice(0, 3);
}

export function selectedComparisonServices(contextKey: string): SearchResult[] {
  const session = sessions.get(contextKey);
  if (!session) return [];
  const byId = new Map(session.result.response.results.map((service) => [service.serviceId, service]));
  const validIds = session.selectedServiceIds.filter((id) => byId.has(id));
  if (validIds.length !== session.selectedServiceIds.length) {
    session.selectedServiceIds = validIds;
  }
  return validIds.flatMap((id) => {
    const service = byId.get(id);
    return service ? [service] : [];
  });
}
