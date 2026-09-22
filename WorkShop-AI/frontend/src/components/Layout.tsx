import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../auth/AuthContext";
import { dashboardPath } from "../auth/role";
import { messageForError } from "../utils/errors";
import { LanguageSwitcher } from "./LanguageSwitcher";

export function Layout() {
  const { user, logout } = useAuth();
  const { t } = useTranslation();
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
          {user && <NavLink to={dashboardPath(user)}>{t("nav.dashboard")}</NavLink>}
          {user?.roles.includes("customer") && (
            <NavLink to="/search">{t("nav.search")}</NavLink>
          )}
          {user?.roles.includes("provider") && (
            <>
              <NavLink to="/provider/services">{t("nav.services")}</NavLink>
              <NavLink to="/provider/availability">{t("nav.availability")}</NavLink>
            </>
          )}
          <NavLink to="/profile">{t("nav.account")}</NavLink>
          <button
            className="link-button"
            onClick={handleLogout}
            disabled={busy}
          >
            {busy ? t("nav.signingOut") : t("nav.signOut")}
          </button>
          <LanguageSwitcher />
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
