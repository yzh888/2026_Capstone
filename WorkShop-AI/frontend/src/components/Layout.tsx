import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useState } from "react";
import { useAuth } from "../auth/AuthContext";
import type { UserRole } from "../types/api";
import { messageForError } from "../utils/errors";

export function Layout({ workspace }: { workspace?: UserRole }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const activeRole = workspace || (location.pathname.startsWith('/provider') ? 'provider' : location.pathname.startsWith('/admin') ? 'admin' : 'customer');
  const home = `/${activeRole}`;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const handleLogout = async () => {
    setBusy(true);
    setError("");
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (caught) {
      setError(messageForError(caught));
      navigate("/login", { replace: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <header className="app-header">
        <NavLink className="brand" to={user ? home : "/"}>
          WorkShop AI
        </NavLink>
        <nav>
          {user && <NavLink to={home} end>Dashboard</NavLink>}
          {activeRole === "customer" && (
            <>
              <NavLink to="/customer/search">Search</NavLink>
              <NavLink to="/customer/requests">My Requests</NavLink>
            </>
          )}
          {activeRole === "provider" && (
            <>
              <NavLink to="/provider/requests">Requests</NavLink>
              <NavLink to="/provider/services">Services</NavLink>
              <NavLink to="/provider/availability">Availability</NavLink>
            </>
          )}
          {activeRole !== 'admin' && user && <NavLink to={`${home}/bookings`}>Bookings</NavLink>}
          {activeRole !== 'admin' && user?.roles.some((role) => role === "customer" || role === "provider") && <NavLink to={`${home}/messages`}>Messages</NavLink>}
          <NavLink to={`${home}/account`}>Account</NavLink>
          <span className="workspace-label">{activeRole === 'provider' ? 'Provider workspace' : activeRole === 'customer' ? 'Customer workspace' : 'Admin workspace'}</span>
          {activeRole === 'provider' && user?.roles.includes('customer') && <NavLink className="workspace-switch" to="/customer">Switch to Customer</NavLink>}
          {activeRole === 'customer' && user?.roles.includes('provider') && <NavLink className="workspace-switch" to="/provider">Switch to Provider</NavLink>}
          <button
            className="link-button"
            onClick={handleLogout}
            disabled={busy}
          >
            {busy ? "Signing out…" : "Sign out"}
          </button>
        </nav>
      </header>
      {error && (
        <div className="global-notice" role="alert">
          {error}
        </div>
      )}
      <Outlet />
    </>
  );
}
