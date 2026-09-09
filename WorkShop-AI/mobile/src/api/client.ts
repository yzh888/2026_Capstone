import type { AuthSession, AuthTokens, LoginRequest, RegisterRequest, User } from '@/src/types/auth';

export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL || 'http://localhost:3001/api/v1').replace(/\/$/, '');
interface ApiErrorBody { error?: { code?: string; message?: string; details?: { field?: string; message: string }[] } }
export class ApiError extends Error {
  constructor(message: string, public status: number | null, public code: string) { super(message); this.name = 'ApiError'; }
}
async function request<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } });
  } catch { throw new ApiError('Unable to reach the server. Check your connection and API address.', null, 'NETWORK_ERROR'); }
  if (!response.ok) {
    let body: ApiErrorBody | undefined;
    try { body = await response.json() as ApiErrorBody; } catch { /* Non-JSON response. */ }
    const details = body?.error?.details?.map((detail) => detail.message).join(' ');
    throw new ApiError(details || body?.error?.message || `Request failed (${response.status}).`, response.status, body?.error?.code || 'HTTP_ERROR');
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}
export const authApi = {
  login: (payload: LoginRequest) => request<AuthSession>('/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  googleMobile: (idToken: string) =>request<AuthSession>('/auth/google/mobile', {method: 'POST', body: JSON.stringify({ idToken }) }),
  register: (payload: RegisterRequest) => request<AuthSession>('/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  refresh: (refreshToken: string) => request<AuthSession>('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken }) }),
  me: (accessToken: string) => request<{ user: User }>('/auth/me', {}, accessToken),
  logout: (refreshToken: string) => request<{ message: string }>('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) }),
};
export function createProvider(accessToken: string, businessName: string) {
  return request('/providers', { method: 'POST', body: JSON.stringify({ businessName }) }, accessToken);
}
export async function restoreSession(tokens: AuthTokens): Promise<AuthSession> {
  try { const { user } = await authApi.me(tokens.accessToken); return { user, tokens }; }
  catch (error) { if (!(error instanceof ApiError) || error.status !== 401) throw error; return authApi.refresh(tokens.refreshToken); }
}
