import { apiRequest } from './client';
import type { UpdateProfileRequest, User } from '../types/api';

export const userApi = {
  getProfile: () => apiRequest<{ user: User }>('/users/me'),
  updateProfile: (payload: UpdateProfileRequest) => 
    apiRequest<{ user: User }>('/users/me', { method: 'PATCH', body: JSON.stringify(payload) }),
  // Field name must be "file"; the browser sets the multipart boundary itself.
  uploadAvatar: (file: File) => {
    const body = new FormData();
    body.append('file', file);
    return apiRequest<{ user: User }>('/users/me/avatar', { method: 'PUT', body });
  },
  removeAvatar: () => apiRequest<{ user: User }>('/users/me/avatar', { method: 'DELETE' }),
};
