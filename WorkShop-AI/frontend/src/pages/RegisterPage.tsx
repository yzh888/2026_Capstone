import { useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import { dashboardPath } from '../auth/role';
import { messageForError } from '../utils/errors';
import { focusFirstInvalid, invalidFieldProps, isEmail, type FieldErrors } from '../utils/formValidation';
import { FieldError } from '../components/FieldError';
import { AuthLayout, AuthLogo, GoogleLoginButton  } from '../components/AuthLayout';

type RegisterField = 'name' | 'email' | 'password';
const REGISTER_FIELD_IDS: Record<RegisterField, string> = { name: 'register-name', email: 'register-email', password: 'register-password' };

function validateRegistration(form: Record<RegisterField, string>): FieldErrors<RegisterField> {
  const errors: FieldErrors<RegisterField> = {};
  if (form.name.trim().length < 2) errors.name = { key: 'errors.NAME_TOO_SHORT' };
  if (!isEmail(form.email)) errors.email = { key: 'errors.field.email' };
  if (form.password.length < 12) errors.password = { key: 'errors.PASSWORD_TOO_SHORT' };
  return errors;
}

export function RegisterPage() {
  const { t } = useTranslation();
  const auth = useAuth();
  const navigate = useNavigate();
  const registrationInProgress = useRef(false);
  const [form, setForm] = useState({ 
    name: '', 
    email: '', 
    password: '' 
  });
  
  const [accountType, setAccountType] = useState<'customer' | 'provider'>('customer');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<RegisterField>>({});

  const change = (field: RegisterField, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };

  if (!auth.isLoading && auth.user && !registrationInProgress.current) {
    return <Navigate to={dashboardPath(auth.user)} replace />;
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const errors = validateRegistration(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      focusFirstInvalid(REGISTER_FIELD_IDS, errors);
      return;
    }


    const selectedAccountType = accountType;

    registrationInProgress.current = true;
    setBusy(true);

    try {
      const user = await auth.register(form);
      if (selectedAccountType === 'provider') {
      navigate('/register/provider-profile', {
        replace: true,
      });
      return;
    }

    navigate(dashboardPath(user), {
      replace: true,
    });
      
    }catch (caught) { 
      registrationInProgress.current = false;
      setError(caught);

    }finally { 
      setBusy(false); 
    }
  };
  return <AuthLayout panelTitle={t('register.panelTitle')} panelCopy={t('register.panelCopy')}>
    <AuthLogo />
    <header className="auth-heading"><h1>{t('register.title')}</h1><p>{t('register.subtitle')}</p></header>
    <div className="account-type" role="group" aria-label={t('register.accountType')}>
      <button type="button" className={accountType === 'customer' ? 'account-type-option selected' : 'account-type-option'} aria-pressed={accountType === 'customer'}   disabled={busy} onClick={() => setAccountType('customer')}>
        <strong>{t('register.customer')}</strong>
      </button>
      <button type="button" className={accountType === 'provider' ? 'account-type-option selected' : 'account-type-option'} aria-pressed={accountType === 'provider'}  disabled={busy}  onClick={() => setAccountType('provider')}>
        <strong>{t('register.provider')}</strong>
      </button>
    </div>
    <form onSubmit={submit} noValidate>
      <label>{t('register.name')}<input {...invalidFieldProps(REGISTER_FIELD_IDS.name, fieldErrors.name)} autoComplete="name" placeholder={t('register.namePlaceholder')} minLength={2} maxLength={120} value={form.name} onChange={(e) => change('name', e.target.value)} required /></label>
      <FieldError inputId={REGISTER_FIELD_IDS.name} error={fieldErrors.name} />
      <label>{t('register.email')}<input {...invalidFieldProps(REGISTER_FIELD_IDS.email, fieldErrors.email)} type="email" autoComplete="email" placeholder={t('register.emailPlaceholder')} maxLength={320} value={form.email} onChange={(e) => change('email', e.target.value)} required /></label>
      <FieldError inputId={REGISTER_FIELD_IDS.email} error={fieldErrors.email} />
      <label>{t('register.password')} <span className="hint">{t('register.passwordHint')}</span><input {...invalidFieldProps(REGISTER_FIELD_IDS.password, fieldErrors.password)} type="password" autoComplete="new-password" placeholder={t('register.passwordPlaceholder')} minLength={12} maxLength={128} value={form.password} onChange={(e) => change('password', e.target.value)} required /></label>
      <FieldError inputId={REGISTER_FIELD_IDS.password} error={fieldErrors.password} />
      {error != null && <p className="error" role="alert">{messageForError(error)}</p>}
      <button className="primary" type="submit" disabled={busy}>{busy ? t('register.submitting') : accountType === 'provider' ? t('register.submitProvider') : t('register.submitCustomer')}</button>
    </form>
    <div className="auth-divider"><span>{t('or')}</span></div>
    <GoogleLoginButton/>
    <p className="auth-switch">{t('register.haveAccount')} <Link to="/login">{t('register.loginLink')}</Link></p>
  </AuthLayout>;
}
