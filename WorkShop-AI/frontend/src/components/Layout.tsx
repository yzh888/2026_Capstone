import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import type { UserRole } from "../types/api";
import { messageForError } from "../utils/errors";

export function Layout({ workspace }: { workspace?: UserRole }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const activeRole = workspace || 'customer';
  const home = `/${activeRole}`;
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
    <div className="workspace-layout">
      <button className="workspace-menu-toggle" type="button" aria-label="Open navigation menu" aria-expanded={menuOpen} aria-controls="workspace-navigation" onClick={() => setMenuOpen((open) => !open)}>Menu</button>
      <aside id="workspace-navigation" className={`workspace-sidebar ${menuOpen ? 'is-open' : ''}`} aria-label="Workspace navigation">
        <NavLink className="brand" to={user ? home : "/"} onClick={() => setMenuOpen(false)}>WorkShop AI</NavLink>
        <span className="workspace-label">{activeRole === 'provider' ? 'Provider workspace' : activeRole === 'customer' ? 'Customer workspace' : 'Admin workspace'}</span>
        <nav onClick={() => setMenuOpen(false)}>
          {activeRole === 'provider' && <NavLink to="/provider" end>Dashboard</NavLink>}
          {activeRole === 'customer' && <><NavLink to="/customer/search">Search</NavLink><NavLink to="/customer/requests">My Requests</NavLink></>}
          {activeRole === 'provider' && <NavLink to="/provider/requests">Requests</NavLink>}
          {activeRole !== 'admin' && <NavLink to={`${home}/bookings`}>Bookings</NavLink>}
          {activeRole !== 'admin' && <NavLink to={`${home}/messages`}>Messages</NavLink>}
        </nav>
        <div className="workspace-sidebar-footer">
          <NavLink to={`${home}/account`} onClick={() => setMenuOpen(false)}>Account</NavLink>
          <button className="link-button" onClick={handleLogout} disabled={busy}>{busy ? "Signing out…" : "Sign out"}</button>
        </div>
      </aside>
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
