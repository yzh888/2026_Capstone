import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { dashboardPath } from "../auth/role";
import { messageForError } from "../utils/errors";

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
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
        <NavLink className="brand" to={user ? dashboardPath(user) : "/"}>
          WorkShop AI
        </NavLink>
        <nav>
          {user && <NavLink to={dashboardPath(user)}>Dashboard</NavLink>}
          {user?.roles.includes("customer") && (
            <>
              <NavLink to="/search">Search</NavLink>
              <NavLink to="/customer/requests">My Requests</NavLink>
            </>
          )}
          {user?.roles.includes("provider") && (
            <>
              <NavLink to="/provider/requests">Requests</NavLink>
              <NavLink to="/provider/services">Services</NavLink>
              <NavLink to="/provider/availability">Availability</NavLink>
            </>
          )}
          <NavLink to="/profile">Account</NavLink>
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
