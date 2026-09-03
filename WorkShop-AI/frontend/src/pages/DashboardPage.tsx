import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import type { UserRole } from '../types/api';

const titles: Record<UserRole, string> = { customer: 'Customer Dashboard', provider: 'Provider Dashboard', admin: 'Admin Dashboard' };

export function DashboardPage({ role }: { role: UserRole }) {
  const { user } = useAuth();
  return <main className="page"><section className="hero-card">
    <p className="eyebrow">Authenticated workspace</p><h1>{titles[role]}</h1>
    <p>Welcome, {user?.displayName}. This minimal entry confirms your account and role access.</p>
    <dl className="details"><div><dt>Email</dt><dd>{user?.email}</dd></div><div><dt>Roles</dt><dd>{user?.roles.join(', ')}</dd></div><div><dt>Status</dt><dd>{user?.accountStatus}</dd></div></dl>
    <Link className="button-link" to="/profile">View profile</Link>
  </section></main>;
}
