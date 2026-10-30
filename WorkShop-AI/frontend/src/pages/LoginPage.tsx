import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import { dashboardPath } from '../auth/role';
import { messageForError } from '../utils/errors';
import { focusFirstInvalid, invalidFieldProps, isEmail, type FieldErrors } from '../utils/formValidation';
import { FieldError } from '../components/FieldError';
import { AuthLayout, AuthLogo, GoogleLoginButton } from '../components/AuthLayout';

import { postLoginPath } from '../auth/role';

type LoginField = 'email' | 'password';
const LOGIN_FIELD_IDS: Record<LoginField, string> = { email: 'login-email', password: 'login-password' };

function validateLogin(email: string, password: string): FieldErrors<LoginField> {
  const errors: FieldErrors<LoginField> = {};
  if (!isEmail(email)) errors.email = { key: 'errors.field.email' };
  if (!password) errors.password = { key: 'errors.form.required' };
  return errors;
}

export function LoginPage() {
  const { t } = useTranslation();
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<LoginField>>({});
  const from = (location.state as { from?: { pathname?: string; search?: string; hash?: string } } | null)?.from;

  // const requested = from?.pathname?.startsWith('/') && !from.pathname.startsWith('//') && from.pathname !== '/login'
  //   ? `${from.pathname}${from.search || ''}${from.hash || ''}` : undefined;

  const requested =
    from?.pathname?.startsWith('/') &&
      !from.pathname.startsWith('//') &&
      from.pathname !== '/login' &&
      from.pathname !== '/forbidden'
      ? `${from.pathname}${from.search || ''}${from.hash || ''}`
      : undefined;

  if (!auth.isLoading && auth.user) {
    return <Navigate to={postLoginPath(auth.user, requested)} replace />;
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(null);
    const errors = validateLogin(email, password);
    setFieldErrors(errors);
    if (Object.keys(errors).length) { focusFirstInvalid(LOGIN_FIELD_IDS, errors); return; }
    setBusy(true);
    try {
      const user = await auth.login({ email, password });
      navigate(requested || dashboardPath(user), { replace: true });
    } catch (caught) { setError(caught); }
    finally { setBusy(false); }
  };
  return <AuthLayout panelTitle={t('login.panelTitle')} panelCopy={t('login.panelCopy')}>
    <AuthLogo />
    <header className="auth-heading"><h1>{t('login.title')}</h1><p>{t('login.subtitle')}</p></header>
    <form onSubmit={submit} noValidate>
      <label>{t('login.email')}<input {...invalidFieldProps(LOGIN_FIELD_IDS.email, fieldErrors.email)} type="email" autoComplete="email" placeholder={t('login.emailPlaceholder')} value={email} onChange={(e) => { setEmail(e.target.value); setFieldErrors((current) => ({ ...current, email: undefined })); }} required /></label>
      <FieldError inputId={LOGIN_FIELD_IDS.email} error={fieldErrors.email} />
      <div className="auth-password-field">
        <label htmlFor={LOGIN_FIELD_IDS.password}>{t('login.password')}</label>
        <div className="auth-password-input">
          <input {...invalidFieldProps(LOGIN_FIELD_IDS.password, fieldErrors.password)} type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder={t('login.passwordPlaceholder')} value={password} onChange={(e) => { setPassword(e.target.value); setFieldErrors((current) => ({ ...current, password: undefined })); }} required />
          <button className="auth-password-toggle" type="button" aria-label={t(showPassword ? 'login.hidePassword' : 'login.showPassword')} aria-pressed={showPassword} onClick={() => setShowPassword((current) => !current)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              {showPassword ? (
                <>
                  <path d="M3 9.5c2.4 2.8 5.4 4.2 9 4.2s6.6-1.4 9-4.2" />
                  <path d="m5.5 12-1.3 1.8M9 13.4l-.5 2M15 13.4l.5 2m3-3.4 1.3 1.8" />
                </>
              ) : (
                <>
                  <path d="M2.25 12C4.3 8.5 7.55 6.75 12 6.75s7.7 1.75 9.75 5.25c-2.05 3.5-5.3 5.25-9.75 5.25S4.3 15.5 2.25 12Z" />
                  <circle cx="12" cy="12" r="2.75" />
                </>
              )}
            </svg>
          </button>
        </div>
      </div>
      <FieldError inputId={LOGIN_FIELD_IDS.password} error={fieldErrors.password} />
      {error != null && <p className="error" role="alert">{messageForError(error)}</p>}
      <button className="primary" type="submit" disabled={busy}>{busy ? t('login.submitting') : t('login.submit')}</button>
    </form>
    <div className="auth-divider"><span>{t('or')}</span></div>
    <GoogleLoginButton />
    <p className="auth-switch">{t('login.noAccount')} <Link to="/register">{t('login.registerLink')}</Link></p>
  </AuthLayout>;
}
