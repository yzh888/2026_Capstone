import { Navigate, Outlet } from 'react-router-dom';
import { hasRole } from '../auth/role';
import { useAuth } from '../auth/AuthContext';
import type { UserRole } from '../types/api';

export function RoleGuard({ allowed }: { allowed: UserRole[] }) {
  const { user } = useAuth();
  return hasRole(user, allowed) ? <Outlet /> : <Navigate to="/forbidden" replace />;
}
