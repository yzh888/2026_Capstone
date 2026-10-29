import { useEffect, useState } from 'react';
const dismissedThisSession = new Set<string>();
export const onboardingKey = (userId: string, role: 'customer' | 'provider') => `onboarding:v1:${userId}:${role}:dismissed`;
function read(key: string) {
  if (dismissedThisSession.has(key)) return true;
  try { return localStorage.getItem(key) === 'true'; } catch { return false; }
}
export function useDismissed(key: string) {
  const [state, setState] = useState(() => ({ key, dismissed: read(key) }));
  useEffect(() => { setState({ key, dismissed: read(key) }); }, [key]);
  const dismiss = () => {
    dismissedThisSession.add(key);
    setState({ key, dismissed: true });
    try { localStorage.setItem(key, 'true'); } catch { /* The session dismissal remains usable. */ }
  };
  return { dismissed: state.key === key ? state.dismissed : read(key), dismiss };
}
