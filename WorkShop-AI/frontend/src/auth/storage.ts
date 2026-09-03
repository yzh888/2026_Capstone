import type { AuthSession, AuthTokens } from '../types/api';

const STORAGE_KEY = 'workshop-ai.auth';

export function readTokens(): AuthTokens | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value ? (JSON.parse(value) as AuthTokens) : null;
  } catch { return null; }
}

export function writeTokens(tokens: AuthTokens) { localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens)); }
export function writeSession(session: AuthSession) { writeTokens(session.tokens); }
export function clearTokens() { localStorage.removeItem(STORAGE_KEY); }
