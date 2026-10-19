import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import { dashboardPath } from '../auth/role';
import { messageForError } from '../utils/errors';
import { focusFirstInvalid, invalidFieldProps, isEmail, type FieldErrors } from '../utils/formValidation';
import { FieldError } from '../components/FieldError';
import { AuthLayout, AuthLogo, GoogleLoginButton } from '../components/AuthLayout';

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

  if (!auth.isLoading && auth.user) return <Navigate to={requested || dashboardPath(auth.user)} replace />;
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
      <label>{t('login.password')}<input {...invalidFieldProps(LOGIN_FIELD_IDS.password, fieldErrors.password)} type="password" autoComplete="current-password" placeholder={t('login.passwordPlaceholder')} value={password} onChange={(e) => { setPassword(e.target.value); setFieldErrors((current) => ({ ...current, password: undefined })); }} required /></label>
      <FieldError inputId={LOGIN_FIELD_IDS.password} error={fieldErrors.password} />
      <p className="auth-session-note">{t('login.sessionNote')}</p>
      {error != null && <p className="error" role="alert">{messageForError(error)}</p>}
      <button className="primary" type="submit" disabled={busy}>{busy ? t('login.submitting') : t('login.submit')}</button>
    </form>
    <div className="auth-divider"><span>{t('or')}</span></div>
    <GoogleLoginButton />
    <p className="auth-switch">{t('login.noAccount')} <Link to="/register">{t('login.registerLink')}</Link></p>
  </AuthLayout>;
}
