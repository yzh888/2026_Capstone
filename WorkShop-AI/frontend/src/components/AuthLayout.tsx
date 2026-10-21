import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from './LanguageSwitcher';

type AuthLayoutProps = {
  children: ReactNode;
  panelTitle: string;
  panelCopy: string;
};

export function AuthLogo() {
  return <div className="auth-logo">
    <span className="auth-logo-mark" aria-hidden="true"><i /><i /><i /></span>
    <span>WorkShop AI</span>
  </div>;
}

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ||
  '/api/v1'
).replace(/\/$/, '');

export function GoogleLoginButton() {
  const { t } = useTranslation();
  const startGoogleLogin = () => {
    window.location.assign(`${API_BASE_URL}/auth/google`);
  };

  // export function GoogleLoginButton() {
  // const startGoogleLogin = () => {
  //   window.location.assign(`${API_BASE_URL}/auth/google`);
  // };

  return (
    <button
      className="google-button"
      type="button"
      onClick={startGoogleLogin}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path
          fill="#4285f4"
          d="M21.6 12.2c0-.7-.1-1.5-.2-2.2H12v4.3h5.4a4.6 4.6 0 0 1-2 3v2.8h3.5c2-1.9 3.2-4.6 3.2-7.9Z"
        />
        <path
          fill="#34a853"
          d="M12 22c2.9 0 5.3-1 7-2.6l-3.5-2.8c-1 .7-2.2 1.1-3.5 1.1-2.8 0-5.2-1.9-6-4.5H2.5V16A10 10 0 0 0 12 22Z"
        />
        <path
          fill="#fbbc05"
          d="M6 13.2a6 6 0 0 1 0-3.8V6.6H2.5a10 10 0 0 0 0 9.4L6 13.2Z"
        />
        <path
          fill="#ea4335"
          d="M12 5.3c1.6 0 3 .5 4.1 1.6l3.1-3A10 10 0 0 0 2.5 6.6L6 9.4c.8-2.4 3.2-4.1 6-4.1Z"
        />
      </svg>

      {t('continueWithGoogle')}
    </button>
  );
}

export function AuthLayout({ children, panelTitle, panelCopy }: AuthLayoutProps) {
  const { t } = useTranslation();
  return <main className="auth-page">
    <section className="auth-form-side">
      <div className="auth-language"><LanguageSwitcher /></div>
      <div className="auth-card">{children}</div>
    </section>
    <aside className="auth-brand-panel">
      <div className="brand-pattern" aria-hidden="true">
        <span className="pattern-orbit orbit-one" /><span className="pattern-orbit orbit-two" />
        <span className="pattern-tile tile-one" /><span className="pattern-tile tile-two" />
        <span className="pattern-dot dot-one" /><span className="pattern-dot dot-two" />
      </div>
      <div className="brand-panel-copy">
        <span className="brand-panel-kicker">{t('authLayout.kicker')}</span>
        <h2>{panelTitle}</h2>
        <p>{panelCopy}</p>
        <div className="trust-line"><span aria-hidden="true">✓</span> {t('authLayout.trustLine')}</div>
      </div>
    </aside>
  </main>;
}
