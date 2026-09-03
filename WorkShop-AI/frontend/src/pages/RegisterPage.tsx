import { useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { dashboardPath } from '../auth/role';
import { messageForError } from '../utils/errors';
import { AuthLayout, AuthLogo, GooglePlaceholderButton } from '../components/AuthLayout';

export function RegisterPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const registrationInProgress = useRef(false);
  const [form, setForm] = useState({ 
    name: '', 
    email: '', 
    password: '' 
  });
  
  const [accountType, setAccountType] = useState<'customer' | 'provider'>('customer');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!auth.isLoading && auth.user && !registrationInProgress.current) {
    return <Navigate to={dashboardPath(auth.user)} replace />;
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');

    if (form.name.trim().length < 2) { 
      setError('Name must contain at least 2 characters.'); 
      return;
    }

    if (form.password.length < 12) {
      setError('Password must contain at least 12 characters.'); 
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
      setError(messageForError(caught));

    }finally { 
      setBusy(false); 
    }
  };
  return <AuthLayout panelTitle="Your local service community, all in one place." panelCopy="Join a straightforward marketplace designed to help customers and providers work together with confidence.">
    <AuthLogo />
    <header className="auth-heading"><h1>Create your account</h1><p>Join Workshop AI and connect with trusted local services.</p></header>
    <div className="account-type" role="group" aria-label="Account type">
      <button type="button" className={accountType === 'customer' ? 'account-type-option selected' : 'account-type-option'} aria-pressed={accountType === 'customer'} onClick={() => setAccountType('customer')}>
        <strong>Customer</strong>
      </button>
      <button type="button" className={accountType === 'provider' ? 'account-type-option selected' : 'account-type-option'} aria-pressed={accountType === 'provider'} onClick={() => setAccountType('provider')}>
        <strong>Provider</strong>
      </button>
    </div>
    <form onSubmit={submit}>
      <label>Name<input autoComplete="name" placeholder="Your full name" minLength={2} maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
      <label>Email address<input type="email" autoComplete="email" placeholder="you@example.com" maxLength={320} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
      <label>Password <span className="hint">12–128 characters</span><input type="password" autoComplete="new-password" placeholder="Create a secure password" minLength={12} maxLength={128} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" type="submit" disabled={busy}>{busy ? 'Creating account…' : accountType === 'provider' ? 'Continue as provider' : 'Create customer account'}</button>
    </form>
    <div className="auth-divider"><span>or</span></div>
    <GooglePlaceholderButton />
    <p className="auth-switch">Already have an account? <Link to="/login">Log in</Link></p>
  </AuthLayout>;
}
