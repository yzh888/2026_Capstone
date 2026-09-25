import { describe, expect, it } from 'vitest';
import { dashboardPath, hasRole } from './role';
import type { User } from '../types/api';

const user = (roles: User['roles']): User => ({ id: '1', email: 'test@example.com', phone: null, displayName: 'Test', accountStatus: 'active', roles, createdAt: '', updatedAt: '' });

describe('role helpers', () => {
  it('checks actual lowercase backend roles', () => expect(hasRole(user(['customer']), ['admin'])).toBe(false));
  it('prioritizes the admin dashboard, then provider, then customer', () => {
    expect(dashboardPath(user(['customer']))).toBe('/customer/search');
    expect(dashboardPath(user(['customer', 'provider']))).toBe('/provider');
    expect(dashboardPath(user(['customer', 'admin']))).toBe('/admin');
  });
});
