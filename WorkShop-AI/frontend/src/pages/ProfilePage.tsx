import { useEffect, useState, type FormEvent } from 'react';
import { userApi } from '../api/user';
import { useAuth } from '../auth/AuthContext';
import { messageForError } from '../utils/errors';

export function ProfilePage() {
  const auth = useAuth();
  const [form, setForm] = useState({ displayName: '', phone: '' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  useEffect(() => {
    let active = true;
    userApi.getProfile().then(({ user }) => {
      if (!active) return; 
      auth.updateUser(user); setForm({ displayName: user.displayName, phone: user.phone || '' });
    }).catch((caught) => { if (active) setError(messageForError(caught)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(''); setSuccess(''); setBusy(true);
    try {
      const { user } = await userApi.updateProfile({ displayName: form.displayName, phone: form.phone.trim() || null });
      auth.updateUser(user); setForm({ displayName: user.displayName, phone: user.phone || '' }); setSuccess('Profile saved successfully.');
    } catch (caught) { 
      setError(messageForError(caught));
    }finally { setBusy(false); }
  };
  return <main className="page"><section className="content-card"><p className="eyebrow">Account</p><h1>Your profile</h1>
    {loading ? <p aria-live="polite">Loading profile…</p> : error && !auth.user ? <p className="error" role="alert">{error}</p> : <form onSubmit={submit}>
      <label>Display name<input minLength={2} maxLength={120} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} required /></label>
      <label>Email <span className="hint">Read only</span><input value={auth.user?.email || ''} disabled /></label>
      <label>Phone <span className="hint">Optional</span><input type="tel" minLength={7} maxLength={32} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
      {error && <p className="error" role="alert">{error}</p>}{success && <p className="success" role="status">{success}</p>}
      <button className="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
    </form>}
  </section></main>;
}
