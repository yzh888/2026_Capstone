import { apiRequest } from './client';
import type { AuthSession, LoginRequest, RegisterRequest, User } from '../types/api';

export const authApi = {
  register: (payload: RegisterRequest) => apiRequest<AuthSession>('/auth/register', { method: 'POST', body: JSON.stringify(payload) }, false),
  login: (payload: LoginRequest) => apiRequest<AuthSession>('/auth/login', { method: 'POST', body: JSON.stringify(payload) }, false),
  me: () => apiRequest<{ user: User }>('/auth/me'),
  logout: (refreshToken: string) => apiRequest<{ message: string }>('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) }, false),
};
