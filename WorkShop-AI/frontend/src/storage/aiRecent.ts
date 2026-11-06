const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const key = (owner: string) => `workshop-ai.recent-ai.${owner}`;
const activityKey = (owner: string) => `workshop-ai.recent-ai-activity.${owner}`;
// Readable labels for the recent list. They are a local convenience only: the server
// conversation stays the source of truth and nothing here is sent anywhere.
const titleKey = (owner: string) => `workshop-ai.recent-ai-titles.${owner}`;
const TITLE_LENGTH = 60;
function storedActivity(owner: string): Record<string, string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(activityKey(owner)) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] =>
      uuid.test(entry[0]) && typeof entry[1] === 'string' && Number.isFinite(Date.parse(entry[1]))));
  } catch { return {}; }
}
export function conversationActivity(owner: string, id: string): string | null {
  return storedActivity(owner)[id] ?? null;
}
export function recentConversations(owner: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(owner)) ?? '[]');
    if (!Array.isArray(value)) return [];
    const activity = storedActivity(owner);
    return [...new Set(value.filter((id): id is string => typeof id === 'string' && uuid.test(id)))].map((id, index) => ({ id, index }))
      .sort((a, b) => (Date.parse(activity[b.id] ?? '') || 0) - (Date.parse(activity[a.id] ?? '') || 0) || a.index - b.index)
      .slice(0, 20).map(({ id }) => id);
  } catch { return []; }
}
export function rememberConversation(owner: string, id: string, remove = false, updatedAt?: string) {
  if (!uuid.test(id)) return;
  const current = recentConversations(owner);
  const ids = current.filter(value => value !== id);
  try {
    localStorage.setItem(key(owner), JSON.stringify((remove ? ids : current.includes(id) ? current : [id, ...current]).slice(0, 20)));
    const activity = storedActivity(owner);
    if (remove) delete activity[id];
    else if (updatedAt && Number.isFinite(Date.parse(updatedAt))
      && (!activity[id] || Date.parse(updatedAt) >= Date.parse(activity[id]))) activity[id] = updatedAt;
    localStorage.setItem(activityKey(owner), JSON.stringify(activity));
  } catch { /* Chat remains usable when local storage is unavailable. */ }
  if (remove) { forgetConversationTitle(owner, id); forgetPointLabel(id); }
}
function storedTitles(owner: string): Record<string, string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(titleKey(owner)) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => uuid.test(entry[0]) && typeof entry[1] === 'string' && entry[1].trim() !== ''));
  } catch { return {}; }
}
/** Titles for conversations still in the recent list; anything else is ignored. */
export function conversationTitles(owner: string): Record<string, string> {
  const ids = new Set(recentConversations(owner));
  return Object.fromEntries(Object.entries(storedTitles(owner)).filter(([id]) => ids.has(id)));
}
/** Keeps the first title given for a conversation: the start of the user's first request. */
export function rememberConversationTitle(owner: string, id: string, text: string) {
  const compact = text.replace(/\s+/g, ' ').trim();
  if (!uuid.test(id) || !compact) return;
  const titles = conversationTitles(owner);
  if (titles[id]) return;
  titles[id] = compact.length > TITLE_LENGTH ? `${compact.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : compact;
  try { localStorage.setItem(titleKey(owner), JSON.stringify(titles)); } catch { /* Titles are optional. */ }
}
// The server stores a map-picked point as coordinates only (no place name). The label the user
// picked is kept on this device and shown only while the saved coordinates match it exactly.
const pointKey = 'workshop-ai.recent-ai-point-labels';
const POINT_LIMIT = 50;
type PointLabel = { latitude: number; longitude: number; label: string };
function storedPoints(): Record<string, PointLabel> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(pointKey) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, PointLabel] => {
      const point = entry[1] as Partial<PointLabel> | null;
      return uuid.test(entry[0]) && typeof point?.label === 'string' && point.label.trim() !== ''
        && Number.isFinite(point.latitude) && Number.isFinite(point.longitude);
    }));
  } catch { return {}; }
}
export function pointLabel(id: string, latitude: number, longitude: number): string | null {
  const point = storedPoints()[id];
  return point && point.latitude === latitude && point.longitude === longitude ? point.label : null;
}
export function rememberPointLabel(id: string, latitude: number, longitude: number, label: string) {
  const text = label.trim().slice(0, 160);
  if (!uuid.test(id) || !text || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
  if (pointLabel(id, latitude, longitude) === text) return;
  const points = storedPoints();
  delete points[id];
  points[id] = { latitude, longitude, label: text };
  const kept = Object.entries(points).slice(-POINT_LIMIT);
  try { localStorage.setItem(pointKey, JSON.stringify(Object.fromEntries(kept))); } catch { /* Labels are optional. */ }
}
function forgetPointLabel(id: string) {
  const points = storedPoints();
  if (!(id in points)) return;
  delete points[id];
  try { localStorage.setItem(pointKey, JSON.stringify(points)); } catch { /* Labels are optional. */ }
}
function forgetConversationTitle(owner: string, id: string) {
  const titles = storedTitles(owner);
  if (!(id in titles)) return;
  delete titles[id];
  try { localStorage.setItem(titleKey(owner), JSON.stringify(titles)); } catch { /* Titles are optional. */ }
}
