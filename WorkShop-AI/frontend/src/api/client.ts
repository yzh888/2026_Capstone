import type { ApiErrorBody, AuthSession } from '../types/api';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:3001/api/v1').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
    public readonly code: string,
    public readonly details: ApiErrorBody['error'],
  ) { super(message); this.name = 'ApiError'; }
}

export interface TokenStore {
  getAccessToken(): string | null;
  getRefreshToken(): string | null;
  setSession(session: AuthSession): void;
  clear(): void;
}

let tokenStore: TokenStore | null = null;
let refreshPromise: Promise<AuthSession> | null = null;

export function configureTokenStore(store: TokenStore) { tokenStore = store; }

async function parseError(response: Response): Promise<ApiError> {
  let body: ApiErrorBody | undefined;
  try { body = await response.json() as ApiErrorBody; } catch { /* non-JSON response */ }
  const error = body?.error;
  const fallback: Record<number, string> = {
    400: 'Please check the submitted information.',
    401: 'Your session is invalid or has expired.',
    403: 'You do not have permission to perform this action.',
    404: 'The requested resource was not found.',
    500: 'The server encountered an error. Please try again.',
  };
  return new ApiError(error?.message || fallback[response.status] || `Request failed (${response.status}).`, response.status, error?.code || 'HTTP_ERROR', error);
}

async function rawRequest<T>(path: string, options: RequestInit = {}, accessToken?: string | null): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new ApiError('Unable to reach the server. Check your connection and try again.', null, 'NETWORK_ERROR', undefined);
  }
  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

async function rotateTokens(): Promise<AuthSession> {
  const refreshToken = tokenStore?.getRefreshToken();
  if (!refreshToken) throw new ApiError('No refresh token is available.', 401, 'NO_REFRESH_TOKEN', undefined);
  const session = await rawRequest<AuthSession>('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken }) });
  tokenStore?.setSession(session);
  return session;
}

export async function apiRequest<T>(path: string, options: RequestInit = {}, authenticated = true): Promise<T> {
  const token = authenticated ? tokenStore?.getAccessToken() : null;
  try {
    return await rawRequest<T>(path, options, token);
  } catch (error) {
    if (!authenticated || !(error instanceof ApiError) || error.status !== 401 || path === '/auth/refresh') throw error;
    try {
      refreshPromise ??= rotateTokens().finally(() => { refreshPromise = null; });
      const session = await refreshPromise;
      return await rawRequest<T>(path, options, session.tokens.accessToken);
    } catch (refreshError) {
      tokenStore?.clear();
      throw refreshError;
    }
  }
}

export function refreshSession() { return rotateTokens(); }
