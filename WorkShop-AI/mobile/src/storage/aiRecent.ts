import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const idsKey = (owner: string) => `workshop-ai.recent-ai.${owner}`;
const activityKey = (owner: string) => `workshop-ai.recent-ai-activity.${owner}`;
const titleKey = (owner: string) => `workshop-ai.recent-ai-titles.${owner}`;
const TITLE_LENGTH = 60;

async function read(key: string) {
  return Platform.OS === 'web' ? globalThis.localStorage?.getItem(key) ?? null : SecureStore.getItemAsync(key);
}
async function write(key: string, value: string) {
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, value);
  else await SecureStore.setItemAsync(key, value);
}
async function record(key: string): Promise<Record<string, string>> {
  try {
    const value: unknown = JSON.parse(await read(key) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] =>
      uuid.test(entry[0]) && typeof entry[1] === 'string'));
  } catch { return {}; }
}
async function activities(owner: string) {
  const values = await record(activityKey(owner));
  return Object.fromEntries(Object.entries(values).filter(([, value]) => Number.isFinite(Date.parse(value))));
}

export async function recentConversationEntries(owner: string) {
  try {
    const raw: unknown = JSON.parse(await read(idsKey(owner)) ?? '[]');
    if (!Array.isArray(raw)) return [];
    const activity = await activities(owner);
    const titles = await record(titleKey(owner));
    return [...new Set(raw.filter((id): id is string => typeof id === 'string' && uuid.test(id)))]
      .map((id, index) => ({ id, updatedAt: activity[id] ?? null, title: titles[id] ?? null, index }))
      .sort((a, b) => (Date.parse(b.updatedAt ?? '') || 0) - (Date.parse(a.updatedAt ?? '') || 0) || a.index - b.index)
      .slice(0, 20).map(({ index: _index, ...entry }) => entry);
  } catch { return []; }
}
export async function recentConversations(owner: string): Promise<string[]> {
  return (await recentConversationEntries(owner)).map(entry => entry.id);
}

// Serialize owner-scoped index updates so creation, hydration and deletion cannot race SecureStore writes.
let writes: Promise<void> = Promise.resolve();
export function rememberConversation(owner: string, id: string, remove = false, updatedAt?: string): Promise<void> {
  writes = writes.then(async () => {
    if (!uuid.test(id)) return;
    const ids = (await recentConversations(owner)).filter(value => value !== id);
    await write(idsKey(owner), JSON.stringify((remove ? ids : [id, ...ids]).slice(0, 20)));
    const activity = await activities(owner);
    if (remove) delete activity[id];
    else if (updatedAt && Number.isFinite(Date.parse(updatedAt))
      && (!activity[id] || Date.parse(updatedAt) >= Date.parse(activity[id]))) activity[id] = updatedAt;
    await write(activityKey(owner), JSON.stringify(activity));
    if (remove) {
      const titles = await record(titleKey(owner));
      delete titles[id];
      await write(titleKey(owner), JSON.stringify(titles));
    }
  }).catch(() => { /* Chat remains usable when device storage is unavailable. */ });
  return writes;
}

export function rememberConversationTitle(owner: string, id: string, text: string): Promise<void> {
  writes = writes.then(async () => {
    const compact = text.replace(/\s+/g, ' ').trim();
    if (!uuid.test(id) || !compact) return;
    const titles = await record(titleKey(owner));
    if (titles[id]) return;
    titles[id] = compact.length > TITLE_LENGTH ? `${compact.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : compact;
    await write(titleKey(owner), JSON.stringify(titles));
  }).catch(() => { /* Titles are a device-only convenience. */ });
  return writes;
}
