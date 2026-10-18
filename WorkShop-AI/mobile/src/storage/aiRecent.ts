import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const key = (owner: string) => `workshop-ai.recent-ai.${owner}`;
export async function recentConversations(owner: string): Promise<string[]> {
  try {
    const raw = Platform.OS === 'web' ? globalThis.localStorage?.getItem(key(owner)) : await SecureStore.getItemAsync(key(owner));
    const value: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string' && uuid.test(id)))].slice(0, 20) : [];
  } catch { return []; }
}
// Serialize index updates so creation/refresh/deletion cannot race a native storage write.
let writes: Promise<void> = Promise.resolve();
export function rememberConversation(owner: string, id: string, remove = false): Promise<void> {
  writes = writes.then(async () => {
    if (!uuid.test(id)) return;
    const ids = (await recentConversations(owner)).filter(value => value !== id);
    const raw = JSON.stringify((remove ? ids : [id, ...ids]).slice(0, 20));
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(key(owner), raw);
    else await SecureStore.setItemAsync(key(owner), raw);
  }).catch(() => { /* Chat remains usable when storage is unavailable. */ });
  return writes;
}
