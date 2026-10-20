import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { dashboardPath } from '../auth/role';
import { messageForError } from '../utils/errors';
import { AuthLayout, AuthLogo, GoogleLoginButton } from '../components/AuthLayout';

export function LoginPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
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
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const user = await auth.login({ email, password });
      navigate(requested || dashboardPath(user), { replace: true });
    } catch (caught) { setError(messageForError(caught)); }
    finally { setBusy(false); }
  };
  return <AuthLayout panelTitle="Good work starts with the right connection." panelCopy="Find trusted local help and keep every service in one calm, easy-to-manage place.">
    <AuthLogo />
    <header className="auth-heading"><h1>Welcome back</h1><p>Sign in to find and manage trusted local services.</p></header>
    <form onSubmit={submit}>
      <label>Email address<input type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
      <label>Password<input type="password" autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
      <p className="auth-session-note">You stay signed in within this tab. Other tabs can use a different account.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Log in'}</button>
    </form>
    <div className="auth-divider"><span>or</span></div>
    <GoogleLoginButton />
    <p className="auth-switch">Don’t have an account yet? <Link to="/register">Register now</Link></p>
  </AuthLayout>;
}
