import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { isSupportedLanguage, type LanguageCode } from './languages';

// Kept apart from the sign-in tokens so the choice survives logging out.
export const LANGUAGE_STORAGE_KEY = 'workshop-ai.language';

export async function readSavedLanguage(): Promise<LanguageCode | null> {
  try {
    const value = Platform.OS === 'web'
      ? globalThis.localStorage?.getItem(LANGUAGE_STORAGE_KEY)
      : await SecureStore.getItemAsync(LANGUAGE_STORAGE_KEY);
    return isSupportedLanguage(value) ? value : null;
  } catch {
    return null;
  }
}

export async function saveLanguage(language: LanguageCode) {
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(LANGUAGE_STORAGE_KEY, language);
    else await SecureStore.setItemAsync(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Storage can be unavailable; the choice then lasts until the app is closed.
  }
}
