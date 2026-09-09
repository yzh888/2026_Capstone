import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { AuthTokens } from '@/src/types/auth';

const STORAGE_KEY = 'workshop-ai.auth';
export async function readTokens(): Promise<AuthTokens | null> {
  try {
    const value = Platform.OS === 'web' ? globalThis.localStorage?.getItem(STORAGE_KEY) : await SecureStore.getItemAsync(STORAGE_KEY);
    return value ? JSON.parse(value) as AuthTokens : null;
  } catch { return null; }
}
export async function writeTokens(tokens: AuthTokens) {
  const value = JSON.stringify(tokens);
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(STORAGE_KEY, value);
  else await SecureStore.setItemAsync(STORAGE_KEY, value);
}
export async function clearTokens() {
  if (Platform.OS === 'web') globalThis.localStorage?.removeItem(STORAGE_KEY);
  else await SecureStore.deleteItemAsync(STORAGE_KEY);
}
