import { useSyncExternalStore } from 'react';
import type { SearchRouteParams } from '@/src/types/search';
import { cleanSearchValues } from './plainSearch';
let committed: SearchRouteParams | null = null;
const listeners = new Set<() => void>();
export function rememberSearchConditions(params: SearchRouteParams) {
  const next = cleanSearchValues(params);
  if (JSON.stringify(next) === JSON.stringify(committed)) return;
  committed = next; listeners.forEach(listener => listener());
}
export function clearSearchConditions() { committed = null; listeners.forEach(listener => listener()); }
export function useSearchConditions() {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => committed);
}
