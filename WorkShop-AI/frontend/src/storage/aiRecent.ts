const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const key = (owner: string) => `workshop-ai.recent-ai.${owner}`;
export function recentConversations(owner: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(owner)) ?? '[]');
    return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string' && uuid.test(id)))].slice(0, 20) : [];
  } catch { return []; }
}
export function rememberConversation(owner: string, id: string, remove = false) {
  if (!uuid.test(id)) return;
  const ids = recentConversations(owner).filter(value => value !== id);
  try { localStorage.setItem(key(owner), JSON.stringify((remove ? ids : [id, ...ids]).slice(0, 20))); } catch { /* Chat remains usable when local storage is unavailable. */ }
}
