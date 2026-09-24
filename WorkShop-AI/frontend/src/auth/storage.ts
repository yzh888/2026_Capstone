import type { AuthSession, AuthTokens } from '../types/api';

const STORAGE_KEY = 'workshop-ai.auth.tab';
const LEGACY_KEY = 'workshop-ai.auth';

// A tab owns its login. Never migrate the shared legacy credentials: they may
// belong to the other account that was most recently used in another tab.
export function readTokens(): AuthTokens | null {
  try { localStorage.removeItem(LEGACY_KEY); } catch { /* Legacy storage may be unavailable. */ }
  try {
    const value = sessionStorage.getItem(STORAGE_KEY);
    if (!value) return null;
    const tokens = JSON.parse(value) as AuthTokens;
    return typeof tokens.accessToken === 'string' && typeof tokens.refreshToken === 'string' ? tokens : null;
  } catch { return null; }
}

export function writeTokens(tokens: AuthTokens) {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
  try { localStorage.removeItem(LEGACY_KEY); } catch { /* Tab storage remains usable. */ }
}
export function writeSession(session: AuthSession) { writeTokens(session.tokens); }
export function clearTokens() { sessionStorage.removeItem(STORAGE_KEY); }
