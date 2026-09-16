import type { ApiErrorBody, AuthSession } from '../types/api';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
// Keep short-lived page data in memory so navigation and React remounts do not
// send the same request repeatedly. Mutations clear this cache immediately.
const GET_CACHE_TTL_MS = 60_000;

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
let authGeneration = 0;
let refreshFlight: { generation: number; token: string; promise: Promise<AuthSession> } | null = null;
const getCache = new Map<string, { expiresAt: number; value: unknown }>();
const inFlightGets = new Map<string, Promise<unknown>>();

// Invalidate old authenticated responses as well as their cached data.
export function clearApiCache() { authGeneration++; refreshFlight = null; getCache.clear(); inFlightGets.clear(); }
function assertSession(generation: number) {
  if (generation !== authGeneration) throw new ApiError('The signed-in account changed. Please try again.', null, 'SESSION_CHANGED', undefined);
}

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
    429: 'Too many requests. Please wait a moment and try again.',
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
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    throw new ApiError('Unable to reach the server. Check your connection and try again.', null, 'NETWORK_ERROR', undefined);
  }
  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

async function rotateTokens(): Promise<AuthSession> {
  const generation = authGeneration;
  const refreshToken = tokenStore?.getRefreshToken();
  if (!refreshToken) throw new ApiError('No refresh token is available.', 401, 'NO_REFRESH_TOKEN', undefined);
  if (refreshFlight?.generation === generation && refreshFlight.token === refreshToken) return refreshFlight.promise;
  const promise = (async () => {
    const session = await rawRequest<AuthSession>('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken }) });
    assertSession(generation);
    if (tokenStore?.getRefreshToken() !== refreshToken) throw new ApiError('The signed-in account changed.', null, 'SESSION_CHANGED', undefined);
    tokenStore?.setSession(session);
    return session;
  })();
  refreshFlight = { generation, token: refreshToken, promise };
  try { return await promise; }
  finally { if (refreshFlight?.promise === promise) refreshFlight = null; }
}

async function requestWithRefresh<T>(path: string, options: RequestInit, authenticated: boolean): Promise<T> {
  const generation = authGeneration;
  const token = authenticated ? tokenStore?.getAccessToken() : null;
  try {
    const value = await rawRequest<T>(path, options, token);
    if (authenticated) assertSession(generation);
    return value;
  } catch (error) {
    if (authenticated) assertSession(generation);
    if (!authenticated || !(error instanceof ApiError) || error.status !== 401 || path === '/auth/refresh') throw error;
    let nextToken = tokenStore?.getAccessToken();
    if (nextToken === token) {
      const refreshToken = tokenStore?.getRefreshToken();
      try {
        const session = await rotateTokens();
        assertSession(generation);
        nextToken = session.tokens.accessToken;
      } catch (refreshError) {
        assertSession(generation);
        if (refreshError instanceof ApiError && refreshError.status === 401 && tokenStore?.getRefreshToken() === refreshToken) tokenStore?.clear();
        throw refreshError;
      }
    }
    assertSession(generation);
    try {
      const value = await rawRequest<T>(path, options, nextToken);
      assertSession(generation);
      return value;
    } catch (retryError) {
      assertSession(generation);
      if (retryError instanceof ApiError && retryError.status === 401 && tokenStore?.getAccessToken() === nextToken) tokenStore?.clear();
      throw retryError;
    }
  }
}

export async function apiRequest<T>(path: string, options: RequestInit = {}, authenticated = true): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const canReuse = method === 'GET' && !options.signal;
  const cacheKey = `${authenticated ? tokenStore?.getAccessToken() ?? 'anonymous' : 'public'}:${path}`;

  if (canReuse) {
    const cached = getCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.value as T;
    getCache.delete(cacheKey);

    const existing = inFlightGets.get(cacheKey);
    if (existing) return existing as Promise<T>;

    const request = requestWithRefresh<T>(path, options, authenticated)
      .then((value) => {
        getCache.set(cacheKey, {
          expiresAt: Date.now() + GET_CACHE_TTL_MS,
          value,
        });
        return value;
      })
      .finally(() => inFlightGets.delete(cacheKey));
    inFlightGets.set(cacheKey, request);
    return request;
  }

  const result = await requestWithRefresh<T>(path, options, authenticated);
  if (method !== 'GET') getCache.clear();
  return result;
}

export function refreshSession() { return rotateTokens(); }
