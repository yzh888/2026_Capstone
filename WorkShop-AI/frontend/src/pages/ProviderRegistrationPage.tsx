import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { providerApi } from '../api/provider';
import { useAuth } from '../auth/AuthContext';
import { messageForError } from '../utils/errors';
import { AuthLayout, AuthLogo } from '../components/AuthLayout';

export function ProviderRegistrationPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ businessName: '', profileDescription: '', experienceYears: '0' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (auth.user?.roles.includes('provider')) return <Navigate to="/provider" replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (form.businessName.trim().length < 2) {
      setError('Business name must contain at least 2 characters.');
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
      setError(messageForError(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
  <AuthLayout panelTitle="Build your local service presence." panelCopy="Create your provider profile and start connecting with customers who need your skills.">
    <AuthLogo />
    <header className="auth-heading">
      <p className="eyebrow">Provider setup</p>
      <h1>Tell us about your services</h1>
      <p>Complete your provider profile to enter the provider dashboard.</p>
    </header>

    <form onSubmit={submit}>
      <label> Business name
        <input minLength={2} maxLength={160} value={form.businessName}  onChange={(event) =>
            setForm({
              ...form,
              businessName: event.target.value,
            }) }
          required />
      </label>

      <label>
        Profile description
        <span className="hint">Optional</span>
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
        Years of experience
        <span className="hint">0–100</span>
        <input type="number" min={0} max={100} step={1} value={form.experienceYears}
          onChange={(event) =>
            setForm({
              ...form,
              experienceYears: event.target.value,
            })
          }
          required  />
      </label>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <button className="primary" type="submit" disabled={busy}>
        {busy ? 'Creating provider profile…' : 'Complete provider registration'}
      </button>
    </form>
  </AuthLayout>
);
}
