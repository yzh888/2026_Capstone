import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import type { UserRole } from "../types/api";
import { messageForError } from "../utils/errors";

export function Layout({ workspace }: { workspace?: UserRole }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const activeRole = workspace || 'customer';
  const home = `/${activeRole}`;
  const isMyActivity = location.pathname.startsWith('/customer/requests')
    || location.pathname.startsWith('/customer/bookings');
  const isProviderJobs = location.pathname.startsWith('/provider/requests')
    || location.pathname.startsWith('/provider/bookings');
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, []);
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
    <div
      className={`workspace-layout ${activeRole === "customer" ? "workspace-layout--customer" : ""
        }`}
    >
      {activeRole === "customer" ? (
        <header className="customer-navbar">
          <div className="customer-navbar-inner">
            <div className="customer-navbar-identity">
              <NavLink className="brand" to="/customer/search">
                WorkShop AI
              </NavLink>
            </div>

            <nav
              className="customer-navbar-links"
              aria-label="Customer navigation"
            >
              <NavLink to="/customer/search">Search</NavLink>
              <NavLink aria-current={isMyActivity ? 'page' : undefined} className={isMyActivity ? 'active' : undefined} to="/customer/requests">My Activity</NavLink>
              <NavLink to="/customer/messages">Messages</NavLink>
            </nav>

            <div className="customer-navbar-actions">
              <NavLink to="/customer/account">Account</NavLink>
              <button
                className="customer-navbar-signout"
                type="button"
                onClick={handleLogout}
                disabled={busy}
              >
                {busy ? "Signing out…" : "Sign out"}
              </button>
            </div>
          </div>
        </header>
      ) : (
        <>
          <button
            className="workspace-menu-toggle"
            type="button"
            aria-label="Open navigation menu"
            aria-expanded={menuOpen}
            aria-controls="workspace-navigation"
            onClick={() => setMenuOpen((open) => !open)}
          >
            Menu
          </button>

          <aside
            id="workspace-navigation"
            className={`workspace-sidebar ${menuOpen ? "is-open" : ""}`}
            aria-label="Workspace navigation"
          >
            <NavLink
              className="brand"
              to={user ? home : "/"}
              onClick={() => setMenuOpen(false)}
            >
              WorkShop AI
            </NavLink>

            <span className="workspace-label">
              {activeRole === "provider"
                ? "Provider workspace"
                : "Admin workspace"}
            </span>

            <nav
              aria-label={activeRole === "provider" ? "Provider navigation" : "Admin navigation"}
              onClick={() => setMenuOpen(false)}
            >
              {activeRole === "provider" && (
                <NavLink to="/provider" end>
                  Dashboard
                </NavLink>
              )}

              {activeRole === "provider" && (
                <NavLink to="/provider/messages">Messages</NavLink>
              )}

              {activeRole === "provider" && (
                <div className={`workspace-nav-group ${isProviderJobs ? "is-active" : ""}`}>
                  <div className="workspace-nav-group-label">
                    <span aria-hidden="true" className="workspace-nav-group-chevron">▾</span>
                    <span>My Jobs</span>
                  </div>
                  <div className="workspace-nav-group-links">
                    <NavLink to="/provider/requests">Requests</NavLink>
                    <NavLink to="/provider/bookings">Bookings</NavLink>
                  </div>
                </div>
              )}
            </nav>

            <div className="workspace-sidebar-footer">
              <NavLink
                to={`${home}/account`}
                onClick={() => setMenuOpen(false)}
              >
                Account
              </NavLink>

              <button
                className="link-button"
                onClick={handleLogout}
                disabled={busy}
              >
                {busy ? "Signing out…" : "Sign out"}
              </button>
            </div>
          </aside>
        </>
      )}

      <div className="workspace-content">
        {error && (
          <div className="global-notice" role="alert">
            {error}
          </div>
        )}
        <Outlet />
      </div>
    </div>
  );
}
