import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { providerApi } from '../api/provider';
import { useAuth } from '../auth/AuthContext';
import { messageForError } from '../utils/errors';
import { AuthLayout, AuthLogo } from '../components/AuthLayout';

export function ProviderRegistrationPage() {
  const { t } = useTranslation();
  const auth = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ businessName: '', profileDescription: '', experienceYears: '0' });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  if (auth.user?.roles.includes('provider')) return <Navigate to="/provider" replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (form.businessName.trim().length < 2) {
      setError('BUSINESS_NAME_TOO_SHORT');
      return;
    }
    setBusy(true);
    try {
      await providerApi.createProfile({
        businessName: form.businessName,
        ...(form.profileDescription.trim() ? { profileDescription: form.profileDescription } : {}),
        experienceYears: Number(form.experienceYears),
      });
      await auth.refresh();
      navigate('/provider', { replace: true });
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  return (
  <AuthLayout panelTitle={t('providerRegistration.panelTitle')} panelCopy={t('providerRegistration.panelCopy')}>
    <AuthLogo />
    <header className="auth-heading">
      <p className="eyebrow">{t('providerRegistration.eyebrow')}</p>
      <h1>{t('providerRegistration.title')}</h1>
      <p>{t('providerRegistration.subtitle')}</p>
    </header>

    <form onSubmit={submit}>
      <label>{t('providerRegistration.businessName')}
        <input minLength={2} maxLength={160} value={form.businessName}  onChange={(event) =>
            setForm({
              ...form,
              businessName: event.target.value,
            }) }
          required />
      </label>

      <label>
        {t('providerRegistration.description')}
        <span className="hint">{t('providerRegistration.optional')}</span>
        <textarea
          maxLength={2000}
          rows={4}
          value={form.profileDescription}
          onChange={(event) =>
            setForm({
              ...form,
              profileDescription: event.target.value,
            })
          }
        />
      </label>

      <label>
        {t('providerRegistration.experience')}
        <span className="hint">{t('providerRegistration.experienceHint')}</span>
        <input type="number" min={0} max={100} step={1} value={form.experienceYears}
          onChange={(event) =>
            setForm({
              ...form,
              experienceYears: event.target.value,
            })
          }
          required  />
      </label>

      {error != null && (
        <p className="error" role="alert">
          {messageForError(error)}
        </p>
      )}

      <button className="primary" type="submit" disabled={busy}>
        {busy ? t('providerRegistration.submitting') : t('providerRegistration.submit')}
      </button>
    </form>
  </AuthLayout>
);
}
