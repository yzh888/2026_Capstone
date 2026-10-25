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
    public readonly retryAfterMs = 0,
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
let readVersion = 0;
const sharedReads = new Map<string, { value?: unknown; expires: number; flight?: Promise<unknown> }>();
const readCooldowns = new Map<string, number>();
function invalidateSharedReads(mutationPath?: string) {
  readVersion++;
  if (mutationPath?.startsWith('/bookings')) {
    for (const key of sharedReads.keys()) if (key.includes(':/bookings') || key.includes(':/service-requests')) sharedReads.delete(key);
  } else sharedReads.clear();
}


// Invalidate old authenticated responses as well as their cached data.
export function clearApiCache() { authGeneration++; refreshFlight = null; getCache.clear(); inFlightGets.clear(); invalidateSharedReads(); readCooldowns.clear(); }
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
  const retry = response.headers.get('Retry-After');
  const retryAfterMs = retry ? (/^\d+$/.test(retry) ? Number(retry) * 1000 : Math.max(0, Date.parse(retry) - Date.now())) : 60_000;
  return new ApiError(error?.message || fallback[response.status] || `Request failed (${response.status}).`, response.status, error?.code || 'HTTP_ERROR', error, response.status === 429 ? retryAfterMs : 0);
}

async function rawRequest<T>(path: string, options: RequestInit = {}, accessToken?: string | null, readResponse?: (response: Response) => Promise<T>): Promise<T> {
  const scope = accessToken || 'public';
  const retryAt = readCooldowns.get(scope) || 0;
  if (retryAt > Date.now()) throw new ApiError('Too many requests. Please wait before trying again.', 429, 'RATE_LIMITED', undefined, retryAt - Date.now());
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
  if (!response.ok) {
    const error = await parseError(response);
    if (response.status === 429) readCooldowns.set(scope, Date.now() + Math.max(1000, error.retryAfterMs || 60_000));
    throw error;
  }
  if (response.status === 204) return undefined as T;
  return readResponse ? readResponse(response) : response.json() as Promise<T>;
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

async function requestWithRefresh<T>(path: string, options: RequestInit, authenticated: boolean, readResponse?: (response: Response) => Promise<T>): Promise<T> {
  const generation = authGeneration;
  const token = authenticated ? tokenStore?.getAccessToken() : null;
  try {
    const value = await rawRequest<T>(path, options, token, readResponse);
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
      const value = await rawRequest<T>(path, options, nextToken, readResponse);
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

    const version = readVersion;
    const request = requestWithRefresh<T>(path, options, authenticated)
      .then((value) => {
        if (version === readVersion) getCache.set(cacheKey, {
          expiresAt: Date.now() + GET_CACHE_TTL_MS,
          value,
        });
        return value;
      })
      .finally(() => { if (inFlightGets.get(cacheKey) === request) inFlightGets.delete(cacheKey); });
    inFlightGets.set(cacheKey, request);
    return request;
  }

  try { return await requestWithRefresh<T>(path, options, authenticated); }
  finally {
    // Even a failed mutation may have reached the server before its response was
    // lost. Never keep pre-mutation reads after an uncertain outcome.
    if (method !== 'GET') { getCache.clear(); invalidateSharedReads(path); }
  }
}

export function refreshSession() { return rotateTokens(); }

// Share read-only requests even when callers have their own AbortSignals.
// Cancellation stops that consumer; it must not cancel another page's request.
export async function cachedApiRead<T>(path: string, signal?: AbortSignal, force = false, ttlMs = 30_000, authenticated = true): Promise<T> {
  signal?.throwIfAborted();
  const generation = authGeneration, version = readVersion;
  const scope = authenticated ? tokenStore?.getAccessToken() ?? 'anonymous' : 'public';
  const key = `${scope}:${path}`;
  let entry = sharedReads.get(key);
  let pending: Promise<T>;
  if (!force && entry && entry.expires > Date.now()) pending = Promise.resolve(entry.value as T);
  else if (entry?.flight) pending = entry.flight as Promise<T>;
  else {
    const until = readCooldowns.get(scope) || 0;
    if (until > Date.now()) throw new ApiError('Too many requests. Please wait before trying again.', 429, 'RATE_LIMITED', undefined, until - Date.now());
    entry = { expires: 0 }; sharedReads.set(key, entry);
    const current = entry;
    pending = requestWithRefresh<T>(path, {}, authenticated).then(value => {
      if (version === readVersion && generation === authGeneration) {
        current.value = value; current.expires = Date.now() + ttlMs;
      }
      return value;
    }).catch(error => {
      if (generation === authGeneration && error instanceof ApiError && error.status === 429) readCooldowns.set(scope, Date.now() + Math.max(1000, error.retryAfterMs || 60_000));
      throw error;
    }).finally(() => { current.flight = undefined; });
    current.flight = pending;
  }
  pending = pending.then(value => { if (authenticated) assertSession(generation); return value; });
  if (!signal) return pending;
  return new Promise<T>((resolve, reject) => {
    const abort = () => { cleanup(); reject(signal.reason ?? new DOMException('Aborted', 'AbortError')); };
    const cleanup = () => signal.removeEventListener('abort', abort);
    signal.addEventListener('abort', abort, { once: true });
    pending.then(value => { cleanup(); if (!signal.aborted) resolve(value); }, error => { cleanup(); if (!signal.aborted) reject(error); });
    if (signal.aborted) abort();
  });
}

// Protected binary reads use the same session refresh and rate-limit handling as JSON.
export function apiFileRequest(path: string, signal?: AbortSignal) {
  return requestWithRefresh(path, { signal, headers: { Accept: '*/*' } }, true, async response => ({
    blob: await response.blob(),
    disposition: response.headers.get('Content-Disposition'),
  }));
}
