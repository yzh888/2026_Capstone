import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from './ProtectedRoute';
import { RoleGuard } from './RoleGuard';
import * as authModule from '../auth/AuthContext';
import type { User } from '../types/api';

const user: User = { id: '1', email: 'test@example.com', phone: null, displayName: 'Test', accountStatus: 'active', roles: ['customer'], createdAt: '', updatedAt: '' };
const authValue = (currentUser: User | null) => ({ user: currentUser, accessToken: currentUser ? 'token' : null, isAuthenticated: Boolean(currentUser), isLoading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(), refresh: vi.fn(), loadCurrentUser: vi.fn(), updateUser: vi.fn() });

describe('route guards', () => {
  it('redirects unauthenticated users to login', () => {
    vi.spyOn(authModule, 'useAuth').mockReturnValue(authValue(null));
    render(<MemoryRouter initialEntries={['/profile']}><Routes><Route path="/login" element={<p>Login page</p>} /><Route element={<ProtectedRoute />}><Route path="/profile" element={<p>Profile page</p>} /></Route></Routes></MemoryRouter>);
    expect(screen.getByText('Login page')).toBeInTheDocument();
  });

  it('denies a customer access to an admin route', () => {
    vi.spyOn(authModule, 'useAuth').mockReturnValue(authValue(user));
    render(<MemoryRouter initialEntries={['/admin']}><Routes><Route path="/forbidden" element={<p>Access denied</p>} /><Route element={<RoleGuard allowed={['admin']} />}><Route path="/admin" element={<p>Admin page</p>} /></Route></Routes></MemoryRouter>);
    expect(screen.getByText('Access denied')).toBeInTheDocument();
  });
});
