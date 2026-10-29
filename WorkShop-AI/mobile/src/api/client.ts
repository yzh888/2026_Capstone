import type {
  AuthSession,
  AuthTokens,
  LoginRequest,
  RegisterRequest,
  User,
} from '../types/auth';

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL || 'http://localhost:3001/api/v1'
).replace(/\/$/, '');

interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
    details?: { field?: string; message: string }[] | { turn_id?: string };
  };
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
    public readonly code: string,
    public readonly details?: ApiErrorBody['error'],
    public readonly retryAfterMs = 0,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type QueryPrimitive = string | number | boolean | null | undefined;
export type QueryParams = Record<
  string,
  QueryPrimitive | readonly QueryPrimitive[]
>;

interface ApiClientOptions {
  authenticated?: boolean;
  headers?: HeadersInit;
  query?: QueryParams;
  signal?: AbortSignal;
}

interface ApiClientMutationOptions extends ApiClientOptions {
  body?: unknown;
}

interface ApiTokenStore {
  getAccountId(): string | null;
  getTokens(): AuthTokens | null;
  setSession(session: AuthSession): Promise<void>;
  clear(): Promise<void>;
}

let tokenStore: ApiTokenStore | null = null;
let refreshPromise: Promise<AuthSession> | null = null;
const READ_CACHE_TTL_MS = 30_000;
const sharedReads = new Map<
  string,
  { value?: unknown; expiresAt: number; flight?: Promise<unknown> }
>();

function createAbortError() {
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

function abortable<T>(promise: Promise<T>, signal?: AbortSignal) {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? createAbortError());
  }
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      cleanup();
      reject(signal.reason ?? createAbortError());
    };
    const cleanup = () => signal.removeEventListener('abort', abort);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
  });
}

export function configureApiTokenStore(store: ApiTokenStore) {
  tokenStore = store;
}

function appendQuery(path: string, query?: QueryParams) {
  if (!query) return path;

  const params = new URLSearchParams();
  for (const [key, rawValue] of Object.entries(query)) {
    const values = Array.isArray(rawValue) ? rawValue : [rawValue];
    for (const value of values) {
      if (value !== undefined && value !== null) {
        params.append(key, String(value));
      }
    }
  }

  const queryString = params.toString();
  if (!queryString) return path;
  return `${path}${path.includes('?') ? '&' : '?'}${queryString}`;
}

async function parseError(response: Response) {
  let body: ApiErrorBody | undefined;
  try {
    body = (await response.json()) as ApiErrorBody;
  } catch {
    // Non-JSON error responses use the status fallback below.
  }

  const fallback: Record<number, string> = {
    400: 'Please check the submitted information.',
    401: 'Your session is invalid or has expired.',
    403: 'You do not have permission to perform this action.',
    404: 'The requested resource was not found.',
    429: 'Too many requests. Please wait a moment and try again.',
    500: 'The server encountered an error. Please try again.',
  };
  const details = Array.isArray(body?.error?.details) ? body.error.details.map(detail => detail.message).join(' ') : '';
  const retry = response.headers.get('Retry-After');
  const retryAfterMs = retry ? (/^\d+$/.test(retry) ? Number(retry) * 1000 : Math.max(0, Date.parse(retry) - Date.now())) : 60_000;

  return new ApiError(
    details ||
      body?.error?.message ||
      fallback[response.status] ||
      `Request failed (${response.status}).`,
    response.status,
    body?.error?.code || 'HTTP_ERROR',
    body?.error,
    response.status === 429 && Number.isFinite(retryAfterMs) ? retryAfterMs : 0,
  );
}

async function rawRequest<T>(
  path: string,
  options: RequestInit = {},
  accessToken?: string | null,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.body && !(options.body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...options.headers,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new ApiError(
      'Unable to reach the server. Check your connection and API address.',
      null,
      'NETWORK_ERROR',
    );
  }

  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

async function rotateTokens() {
  const refreshToken = tokenStore?.getTokens()?.refreshToken;
  if (!refreshToken) {
    throw new ApiError(
      'No refresh token is available.',
      401,
      'NO_REFRESH_TOKEN',
    );
  }

  const session = await rawRequest<AuthSession>('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refreshToken }),
  });
  if (tokenStore?.getTokens()?.refreshToken !== refreshToken) throw new ApiError('The signed-in account changed.', null, 'SESSION_CHANGED');
  await tokenStore?.setSession(session);
  return session;
}

async function requestWithRefresh<T>(
  path: string,
  options: RequestInit,
  authenticated: boolean,
) {
  const requestAccount = tokenStore?.getAccountId();
  const assertAiSession = () => {
    if (authenticated && path.startsWith('/ai-v3/') && tokenStore?.getAccountId() !== requestAccount) throw new ApiError('The signed-in account changed.', null, 'SESSION_CHANGED');
  };
  const accessToken = authenticated
    ? tokenStore?.getTokens()?.accessToken
    : null;

  try {
    const result = await rawRequest<T>(path, options, accessToken);
    assertAiSession();
    return result;
  } catch (error) {
    assertAiSession();
    if (
      !authenticated ||
      !(error instanceof ApiError) ||
      error.status !== 401 ||
      path === '/auth/refresh'
    ) {
      throw error;
    }

    try {
      refreshPromise ??= rotateTokens().finally(() => {
        refreshPromise = null;
      });
      const session = await refreshPromise;
      assertAiSession();
      const result = await rawRequest<T>(
        path,
        options,
        session.tokens.accessToken,
      );
      assertAiSession();
      return result;
    } catch (refreshError) {
      if (!(refreshError instanceof ApiError && refreshError.code === 'SESSION_CHANGED')) await tokenStore?.clear();
      throw refreshError;
    }
  }
}

function toRequestBody(body: unknown) {
  if (body === undefined) return undefined;
  return body instanceof FormData ? body : JSON.stringify(body);
}

async function apiRequest<T>(
  path: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  options: ApiClientMutationOptions = {},
) {
  const { authenticated = true, body, headers, query, signal } = options;
  const resolvedPath = appendQuery(path, query);
  if (method !== 'GET') {
    const result = await requestWithRefresh<T>(
      resolvedPath,
      { method, body: toRequestBody(body), headers, signal },
      authenticated,
    );
    // A successful write may change any cached list or detail response.
    sharedReads.clear();
    return result;
  }

  const scope = authenticated
    ? tokenStore?.getTokens()?.accessToken ?? 'anonymous'
    : 'public';
  const key = `${scope}:${resolvedPath}`;
  const existing = sharedReads.get(key);
  if (existing?.value !== undefined && existing.expiresAt > Date.now()) {
    return existing.value as T;
  }
  if (existing?.flight) return abortable(existing.flight as Promise<T>, signal);

  const entry: { value?: unknown; expiresAt: number; flight?: Promise<unknown> } = {
    expiresAt: 0,
  };
  const flight = requestWithRefresh<T>(resolvedPath, { method, headers }, authenticated)
    .then((value) => {
      entry.value = value;
      entry.expiresAt = Date.now() + READ_CACHE_TTL_MS;
      return value;
    })
    .finally(() => {
      entry.flight = undefined;
    });
  entry.flight = flight;
  sharedReads.set(key, entry);
  return abortable(flight, signal);
}

export const apiClient = {
  get: <T>(path: string, options: ApiClientOptions = {}) =>
    apiRequest<T>(path, 'GET', options),
  getFresh: <T>(path: string, options: ApiClientOptions = {}) => {
    const { authenticated = true, headers, query, signal } = options;
    return requestWithRefresh<T>(
      appendQuery(path, query),
      { method: 'GET', headers, signal },
      authenticated,
    );
  },
  post: <T>(path: string, options: ApiClientMutationOptions = {}) =>
    apiRequest<T>(path, 'POST', options),
  put: <T>(path: string, options: ApiClientMutationOptions = {}) =>
    apiRequest<T>(path, 'PUT', options),
  patch: <T>(path: string, options: ApiClientMutationOptions = {}) =>
    apiRequest<T>(path, 'PATCH', options),
  delete: <T>(path: string, options: ApiClientMutationOptions = {}) =>
    apiRequest<T>(path, 'DELETE', options),
};

export const authApi = {
  login: (payload: LoginRequest) =>
    apiClient.post<AuthSession>('/auth/login', {
      authenticated: false,
      body: payload,
    }),
  googleMobile: (idToken: string) =>
    apiClient.post<AuthSession>('/auth/google/mobile', {
      authenticated: false,
      body: { idToken },
    }),
  register: (payload: RegisterRequest) =>
    apiClient.post<AuthSession>('/auth/register', {
      authenticated: false,
      body: payload,
    }),
  refresh: (refreshToken: string) =>
    apiClient.post<AuthSession>('/auth/refresh', {
      authenticated: false,
      body: { refreshToken },
    }),
  me: (accessToken: string) =>
    rawRequest<{ user: User }>('/auth/me', {}, accessToken),
  logout: (refreshToken: string) =>
    apiClient.post<{ message: string }>('/auth/logout', {
      authenticated: false,
      body: { refreshToken },
    }),
};

export function createProvider(accessToken: string, businessName: string) {
  return rawRequest(
    '/providers',
    { method: 'POST', body: JSON.stringify({ businessName }) },
    accessToken,
  );
}

export async function restoreSession(tokens: AuthTokens): Promise<AuthSession> {
  try {
    const { user } = await authApi.me(tokens.accessToken);
    return { user, tokens };
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    return authApi.refresh(tokens.refreshToken);
  }
}

// Used by the provider workspace cache to isolate retained data by account.
export function currentApiAccountId() { return tokenStore?.getAccountId() ?? null; }
