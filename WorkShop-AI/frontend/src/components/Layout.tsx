import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { supportApi } from "../api/support";
import type { UserRole } from "../types/api";
import { messageForError } from "../utils/errors";

export interface LayoutOutletContext {
  setHasUnreadConversations: (hasUnread: boolean) => void;
  setHasUnreadActivity: (hasUnread: boolean) => void;
  setHasUnreadProviderRequests: (hasUnread: boolean) => void;
  setHasUnreadProviderBookings: (hasUnread: boolean) => void;
}

export function Layout({ workspace }: { workspace?: UserRole }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const activeRole = workspace || 'customer';
  const home = `/${activeRole}`;
  const isMyActivity = location.pathname.startsWith('/customer/requests')
    || location.pathname.startsWith('/customer/bookings')
    || location.pathname.startsWith('/customer/references');
  const isProviderJobs = location.pathname.startsWith('/provider/requests')
    || location.pathname.startsWith('/provider/bookings');
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [hasUnreadConversations, setHasUnreadConversations] = useState(false);
  const [hasUnreadActivity, setHasUnreadActivity] = useState(false);
  const [hasUnreadProviderRequests, setHasUnreadProviderRequests] = useState(false);
  const [hasUnreadProviderBookings, setHasUnreadProviderBookings] = useState(false);
  useEffect(() => {
    if (!user || activeRole === 'admin') {
      setHasUnreadConversations(false);
      return;
    }
    if (location.pathname.startsWith('/customer/messages') || location.pathname.startsWith('/provider/messages')) return;
    const controller = new AbortController();
    const unread = activeRole === 'provider'
      ? supportApi.providerUnreadMessageNotifications(user.id, controller.signal, true)
      : supportApi.unreadMessageNotifications(controller.signal, true);
    void unread
      .then((notifications) => setHasUnreadConversations(notifications.length > 0))
      .catch(() => { /* A notification failure must not affect workspace navigation. */ });
    return () => controller.abort();
  }, [activeRole, user?.id, location.pathname]);
  useEffect(() => {
    if (!user || activeRole !== 'customer') {
      setHasUnreadActivity(false);
      return;
    }
    const activityHeaderOwnsState = location.pathname === '/customer/requests'
      || location.pathname === '/customer/bookings'
      || location.pathname === '/customer/references';
    if (activityHeaderOwnsState) {
      setHasUnreadActivity(false);
      return;
    }
    const controller = new AbortController();
    void supportApi.customerActivityNotifications(user.id, { unreadOnly: true, signal: controller.signal, force: true })
      .then((notifications) => setHasUnreadActivity(notifications.length > 0))
      .catch(() => { /* Activity notification failures must not affect navigation. */ });
    return () => controller.abort();
  }, [activeRole, user?.id, location.pathname]);
  useEffect(() => {
    if (!user || activeRole !== 'provider') {
      setHasUnreadProviderRequests(false);
      setHasUnreadProviderBookings(false);
      return;
    }
    const controller = new AbortController();
    void supportApi.providerActivityNotifications(user.id, { unreadOnly: true, signal: controller.signal, force: true })
      .then(({ requests, bookings }) => {
        setHasUnreadProviderRequests(requests.length > 0);
        setHasUnreadProviderBookings(bookings.length > 0);
      })
      .catch(() => { /* Job notification failures must not affect navigation. */ });
    return () => controller.abort();
  }, [activeRole, user?.id, location.pathname]);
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
      className={`workspace-layout workspace-layout--${activeRole}`}
    >
      <a className="skip-link" href="#workspace-main">Skip to content</a>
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
              <NavLink to="/customer/assistant">AI Assistant</NavLink>
              <NavLink aria-current={isMyActivity ? 'page' : undefined} className={isMyActivity ? 'active' : undefined} to="/customer/requests"><span>My Activity</span>{hasUnreadActivity && <span className="message-unread-dot" aria-hidden="true" />}</NavLink>
              <NavLink to="/customer/messages"><span>Messages</span>{hasUnreadConversations && <span className="message-unread-dot" aria-hidden="true" />}</NavLink>
            </nav>

            <div className="customer-navbar-actions">
              <NavLink to="/help">Help</NavLink>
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
                <NavLink to="/provider/messages"><span>Messages</span>{hasUnreadConversations && <span className="message-unread-dot" aria-hidden="true" />}</NavLink>
              )}

              {activeRole === "provider" && (
                <div className={`workspace-nav-group ${isProviderJobs ? "is-active" : ""}`}>
                  <div className="workspace-nav-group-label">
                    <span aria-hidden="true" className="workspace-nav-group-chevron">▾</span>
                    <span>My Jobs</span>
                    {(hasUnreadProviderRequests || hasUnreadProviderBookings) && <span className="message-unread-dot" aria-hidden="true" />}
                  </div>
                  <div className="workspace-nav-group-links">
                    <NavLink to="/provider/requests"><span>Requests</span>{hasUnreadProviderRequests && <span className="message-unread-dot" aria-hidden="true" />}</NavLink>
                    <NavLink to="/provider/bookings"><span>Bookings</span>{hasUnreadProviderBookings && <span className="message-unread-dot" aria-hidden="true" />}</NavLink>
                  </div>
                </div>
              )}

              {activeRole === "admin" && <>
                <NavLink to="/admin" end>Overview</NavLink>
                <NavLink to="/admin/customers">Customers</NavLink>
                <NavLink to="/admin/providers">Providers</NavLink>
                <NavLink to="/admin/services">Service Listings</NavLink>
                <NavLink to="/admin/credentials">Provider Credentials</NavLink>
                <NavLink to="/admin/payments">Payment Records</NavLink>
              </>}
            </nav>

            <div className="workspace-sidebar-footer">
              <NavLink to="/help" onClick={() => setMenuOpen(false)}>Help Center</NavLink>
              <NavLink
                to={`${home}/account`}
                onClick={() => setMenuOpen(false)}
              >
                {activeRole === 'admin' ? 'My Account' : 'Account'}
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

      <div className="workspace-content" id="workspace-main" tabIndex={-1}>
        {error && (
          <div className="global-notice" role="alert">
            {error}
          </div>
        )}
        <Outlet context={{ setHasUnreadConversations, setHasUnreadActivity, setHasUnreadProviderRequests, setHasUnreadProviderBookings } satisfies LayoutOutletContext} />
      </div>
    </div>
  );
}
