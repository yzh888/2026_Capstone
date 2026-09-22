import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { dashboardPath } from '../auth/role';

export function ForbiddenPage() {
  const { user } = useAuth();
  return <main className="center-card" lang="en"><p className="eyebrow">403</p><h1>Access denied</h1><p>Your account does not have permission to view this page.</p><Link className="button-link" to={user ? dashboardPath(user) : '/login'}>Return to dashboard</Link></main>;
}
