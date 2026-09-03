import type { User, UserRole } from '../types/api';

export function hasRole(user: User | null, allowed: UserRole[]) {
  return Boolean(user && allowed.some((role) => user.roles.includes(role)));
}

export function dashboardPath(user: User) {
  if (user.roles.includes('admin')) return '/admin';
  if (user.roles.includes('provider')) return '/provider';
  return '/customer';
}
