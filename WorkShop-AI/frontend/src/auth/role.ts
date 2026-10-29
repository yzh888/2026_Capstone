import type { User, UserRole } from '../types/api';

export type Workspace = 'admin' | 'provider' | 'customer';

export function hasRole(user: User | null, allowed: UserRole[]) {
  return Boolean(user && allowed.some((role) => user.roles.includes(role)));
}

export function dashboardPath(user: User) {
  const workspace = effectiveWorkspace(user);
  return workspace === 'admin' ? '/admin' : workspace === 'provider' ? '/provider' : '/customer/search';
}

/** The one front-end workspace an account may use. Keep this decision out of UI components. */
export function effectiveWorkspace(user: Pick<User, 'roles'> | null | undefined): Workspace | null {
  if (!user) return null;
  if (user.roles.includes('admin')) return 'admin';
  if (user.roles.includes('provider')) return 'provider';
  return 'customer';
}

/** Maps an obsolete customer URL to its provider equivalent for a dual-role account. */
export function providerPathForCustomerPath(pathname: string) {
  const suffix = pathname.replace(/^\/customer(?:\/|$)/, '');
  if (!suffix || suffix === 'dashboard' || suffix.startsWith('search')) return '/provider';
  if (suffix === 'account') return '/provider/account';
  if (suffix.startsWith('bookings')) return `/provider/${suffix}`;
  if (suffix.startsWith('messages')) return `/provider/${suffix}`;
  if (suffix.startsWith('requests')) return `/provider/${suffix}`;
  return '/provider';
}

export function postLoginPath(user: User, requested?: string) {
  const fallback = dashboardPath(user);
  if (!requested) return fallback;

  const workspace = effectiveWorkspace(user);

  if (workspace === 'admin') {
    return requested.startsWith('/admin') ? requested : fallback;
  }

  if (workspace === 'provider') {
    return requested.startsWith('/provider') ? requested : fallback;
  }

  return requested.startsWith('/customer') ? requested : fallback;
}