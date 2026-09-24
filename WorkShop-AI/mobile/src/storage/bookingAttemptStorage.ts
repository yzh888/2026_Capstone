import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

function storageKey(userId: string, quoteId: string) {
  return `workshop-ai.booking-attempt.${userId}.${quoteId}`;
}

export async function hasPendingBookingAttempt(userId: string, quoteId: string) {
  try {
    const key = storageKey(userId, quoteId);
    const value =
      Platform.OS === 'web'
        ? globalThis.localStorage?.getItem(key)
        : await SecureStore.getItemAsync(key);
    return value === 'pending';
  } catch {
    return false;
  }
}

export async function setPendingBookingAttempt(
  userId: string,
  quoteId: string,
  pending: boolean,
) {
  const key = storageKey(userId, quoteId);
  if (Platform.OS === 'web') {
    if (pending) globalThis.localStorage?.setItem(key, 'pending');
    else globalThis.localStorage?.removeItem(key);
    return;
  }

  if (pending) await SecureStore.setItemAsync(key, 'pending');
  else await SecureStore.deleteItemAsync(key);
}
