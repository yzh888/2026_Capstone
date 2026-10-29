import { useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
const dismissedThisSession = new Set<string>();
// SecureStore keys support letters, digits, '.', '-' and '_' (not colons).
export const onboardingKey = (userId: string, role: 'customer' | 'provider') => `onboarding.v1.${userId}.${role}.dismissed`;
export function useDismissed(key: string) {
  const [state, setState] = useState({ key, ready: false, dismissed: false });
  useEffect(() => {
    let current = true;
    if (dismissedThisSession.has(key)) { setState({ key, ready: true, dismissed: true }); return; }
    void (async () => {
      let dismissed = false;
      try { dismissed = (Platform.OS === 'web' ? globalThis.localStorage?.getItem(key) : await SecureStore.getItemAsync(key)) === 'true'; } catch { /* Preferences never block the page. */ }
      if (current) setState({ key, ready: true, dismissed: dismissed || dismissedThisSession.has(key) });
    })();
    return () => { current = false; };
  }, [key]);
  const dismiss = () => {
    dismissedThisSession.add(key); setState({ key, ready: true, dismissed: true });
    void (async () => { try {
      if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, 'true');
      else await SecureStore.setItemAsync(key, 'true');
    } catch { /* The session dismissal remains usable. */ } })();
  };
  return { ready: state.key === key && state.ready, dismissed: state.key === key && state.dismissed, dismiss };
}
