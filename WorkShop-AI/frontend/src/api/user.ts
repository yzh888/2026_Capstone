import { apiRequest } from './client';
import type { UpdateProfileRequest, User } from '../types/api';

export const userApi = {
  getProfile: () => apiRequest<{ user: User }>('/users/me'),
  updateProfile: (payload: UpdateProfileRequest) => 
    apiRequest<{ user: User }>('/users/me', { method: 'PATCH', body: JSON.stringify(payload) }),
};
