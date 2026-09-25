import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { effectiveWorkspace, hasRole, providerPathForCustomerPath, type Workspace } from '../auth/role';
import { useAuth } from '../auth/AuthContext';
import type { UserRole } from '../types/api';

export function RoleGuard({ allowed }: { allowed: UserRole[] }) {
  const { user } = useAuth();
  return hasRole(user, allowed) ? <Outlet /> : <Navigate to="/forbidden" replace />;
}

/** Prevents dual-role accounts from ever mounting customer UI before redirecting. */
export function WorkspaceGuard({ workspace }: { workspace: Exclude<Workspace, 'admin'> }) {
  const { user } = useAuth();
  const location = useLocation();
  const effective = effectiveWorkspace(user);
  if (effective === workspace) return <Outlet />;
  if (workspace === 'customer' && effective === 'provider') {
    return <Navigate to={`${providerPathForCustomerPath(location.pathname)}${location.search}${location.hash}`} replace />;
  }
  return <Navigate to="/forbidden" replace />;
}
