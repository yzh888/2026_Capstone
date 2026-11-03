import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../auth/AuthContext";
import { supportApi } from "../api/support";
import type { UserRole } from "../types/api";
import { messageForError } from "../utils/errors";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { ProviderTour } from './onboarding/ProviderTour';

export interface LayoutOutletContext {
  setHasUnreadConversations: (hasUnread: boolean) => void;
  setHasUnreadActivity: (hasUnread: boolean) => void;
  setHasUnreadProviderRequests: (hasUnread: boolean) => void;
  setHasUnreadProviderBookings: (hasUnread: boolean) => void;
}

export function Layout({ workspace }: { workspace?: UserRole }) {
  const { user, logout } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  // Page transition: fade the content in and lift it slightly on every route
  // change. Uses the Web Animations API so pages are not remounted and keep
  // their state; skipped when the user prefers reduced motion.
  const pageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = pageRef.current;
    if (!node || typeof node.animate !== "function") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    node.animate(
      [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }],
      { duration: 280, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" },
    );
  }, [location.pathname]);

  // Cursor spotlight on cards: store the pointer position on the hovered
  // card as CSS variables; ux.css draws a soft glow there.
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(".search-category-card, .search-result-card") : null;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      target.style.setProperty("--spot-x", `${event.clientX - rect.left}px`);
      target.style.setProperty("--spot-y", `${event.clientY - rect.top}px`);
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    return () => document.removeEventListener("pointermove", onMove);
  }, []);

  // Frosted navbar once the page is scrolled.
  useEffect(() => {
    const root = document.documentElement;
    const onScroll = (event: Event) => {
      const target = event.target;
      const top = target instanceof HTMLElement ? target.scrollTop : window.scrollY;
      root.classList.toggle("ws-scrolled", Math.max(top, window.scrollY) > 8);
    };
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => { document.removeEventListener("scroll", onScroll, { capture: true }); root.classList.remove("ws-scrolled"); };
  }, []);
  const activeRole = workspace || 'customer';
  const home = `/${activeRole}`;
  const isMyActivity = location.pathname.startsWith('/customer/requests')
    || location.pathname.startsWith('/customer/bookings')
    || location.pathname.startsWith('/customer/references');
  const isProviderJobs = location.pathname.startsWith('/provider/requests')
    || location.pathname.startsWith('/provider/bookings');
  const [error, setError] = useState<unknown>(null);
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
    setError(null);
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (caught) {
      setError(caught);
      navigate("/login", { replace: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className={`workspace-layout workspace-layout--${activeRole}`}
    >
      <a className="skip-link" href="#workspace-main">{t("accessibility.skipToContent")}</a>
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
              aria-label={t("nav.customerNavigation")}
            >
              <NavLink to="/customer/search">{t("nav.search")}</NavLink>
              <NavLink to="/customer/assistant">{t("nav.aiAssistant")}</NavLink>
              <NavLink aria-current={isMyActivity ? 'page' : undefined} className={isMyActivity ? 'active' : undefined} to="/customer/requests"><span>{t("nav.myActivity")}</span>{hasUnreadActivity && <span className="message-unread-dot" aria-hidden="true" />}</NavLink>
              <NavLink to="/customer/messages"><span>{t("nav.messages")}</span>{hasUnreadConversations && <span className="message-unread-dot" aria-hidden="true" />}</NavLink>
            </nav>

            <div className="customer-navbar-actions">
              <LanguageSwitcher />
              <NavLink to="/help">{t("nav.help")}</NavLink>
              <NavLink to="/customer/account">{t("nav.account")}</NavLink>
              <button
                className="customer-navbar-signout"
                type="button"
                onClick={handleLogout}
                disabled={busy}
              >
                {busy ? t("nav.signingOut") : t("nav.signOut")}
              </button>
            </div>
          </div>
        </header>
      ) : (
        <>
          <button
            className="workspace-menu-toggle"
            type="button"
            aria-label={t("nav.openMenu")}
            aria-expanded={menuOpen}
            aria-controls="workspace-navigation"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {t("nav.menu")}
          </button>

          <aside
            id="workspace-navigation"
            className={`workspace-sidebar ${menuOpen ? "is-open" : ""}`}
            aria-label={t("nav.workspaceNavigation")}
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
                ? t("nav.providerWorkspace")
                : t("nav.adminWorkspace")}
            </span>

            <nav
              aria-label={activeRole === "provider" ? t("nav.providerNavigation") : t("nav.adminNavigation")}
              onClick={() => setMenuOpen(false)}
            >
              {activeRole === "provider" && (
                <NavLink to="/provider" end>
                  {t("nav.dashboard")}
                </NavLink>
              )}

              {activeRole === "provider" && (
                <NavLink to="/provider/messages"><span>{t("nav.messages")}</span>{hasUnreadConversations && <span className="message-unread-dot" aria-hidden="true" />}</NavLink>
              )}

              {activeRole === "provider" && (
                <NavLink to="/provider/demand-forecast">{t("nav.demandForecast")}</NavLink>
              )}

              {activeRole === "provider" && (
                <div className={`workspace-nav-group ${isProviderJobs ? "is-active" : ""}`}>
                  <div className="workspace-nav-group-label">
                    <span aria-hidden="true" className="workspace-nav-group-chevron" />
                    <span>{t("nav.myJobs")}</span>
                    {(hasUnreadProviderRequests || hasUnreadProviderBookings) && <span className="message-unread-dot" aria-hidden="true" />}
                  </div>
                  <div className="workspace-nav-group-links">
                    <NavLink to="/provider/requests"><span>{t("nav.requests")}</span>{hasUnreadProviderRequests && <span className="message-unread-dot" aria-hidden="true" />}</NavLink>
                    <NavLink to="/provider/bookings"><span>{t("nav.bookings")}</span>{hasUnreadProviderBookings && <span className="message-unread-dot" aria-hidden="true" />}</NavLink>
                  </div>
                </div>
              )}

              {activeRole === "admin" && <>
                <NavLink to="/admin" end>{t("admin.nav.overview")}</NavLink>
                <NavLink to="/admin/customers">{t("admin.nav.customers")}</NavLink>
                <NavLink to="/admin/providers">{t("admin.nav.providers")}</NavLink>
                <NavLink to="/admin/services">{t("admin.nav.serviceListings")}</NavLink>
                <NavLink to="/admin/credentials">{t("admin.nav.providerCredentials")}</NavLink>
                <NavLink to="/admin/payments">{t("admin.nav.paymentRecords")}</NavLink>
              </>}
            </nav>

            <div className="workspace-sidebar-footer">
              <NavLink to="/help" onClick={() => setMenuOpen(false)}>
                {t("nav.helpCenter")}
              </NavLink>

              <NavLink
                to={`${home}/account`}
                onClick={() => setMenuOpen(false)}
              >
                {activeRole === "admin" ? t("nav.myAccount") : t("nav.account")}
              </NavLink>

              <button
                className="link-button"
                onClick={handleLogout}
                disabled={busy}
              >
                {busy ? t("nav.signingOut") : t("nav.signOut")}
              </button>
            </div>

            <div className="workspace-sidebar-language">
              <LanguageSwitcher />
            </div>
          </aside>
        </>
      )}

      <div className="workspace-content" id="workspace-main" tabIndex={-1}>
        {error != null && (
          <div className="global-notice" role="alert">
            {messageForError(error)}
          </div>
        )}
        <div ref={pageRef} className="page-transition">
          <Outlet context={{ setHasUnreadConversations, setHasUnreadActivity, setHasUnreadProviderRequests, setHasUnreadProviderBookings } satisfies LayoutOutletContext} />
        </div>
      </div>
      {activeRole === 'provider' && <ProviderTour />}
    </div>
  );
}
