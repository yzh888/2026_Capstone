import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { userApi } from '../api/user';
import { useAuth } from '../auth/AuthContext';
import { messageForError } from '../utils/errors';
import { EditProviderProfilePage } from './EditProviderProfilePage';

function ProfileSection({ title, className = '', children }: { title: string; className?: string; children: ReactNode }) {
  return <section className={`profile-card ${className}`}><h2>{title}</h2>{children}</section>;
}

function Initials({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'WA';
  return <div className="profile-avatar">{initials}</div>;
}

function EmptyState({ children }: { children: ReactNode }) {
  return <p className="profile-empty">{children}</p>;
}

function CustomerAccountPage() {
  const auth = useAuth();
  const nameRef = useRef<HTMLInputElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [form, setForm] = useState({ displayName: '', phone: '' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    userApi.getProfile().then(({ user }) => {
      if (!active) return;
      auth.updateUser(user);
      setForm({ displayName: user.displayName, phone: user.phone || '' });
    }).catch((caught) => { if (active) setError(messageForError(caught)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!isEditing) return;
    nameRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) setIsEditing(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [isEditing, busy]);

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(''); setSuccess(''); setBusy(true);
    try {
      const { user } = await userApi.updateProfile({ displayName: form.displayName, phone: form.phone.trim() || null });
      auth.updateUser(user); setForm({ displayName: user.displayName, phone: user.phone || '' }); setSuccess('Profile saved successfully.'); setIsEditing(false);
    } catch (caught) {
      setError(messageForError(caught));
    } finally { setBusy(false); }
  };

  const startEditing = () => {
    setSuccess('');
    setIsEditing(true);
  };

  if (loading) return <main className="profile-page" lang="en"><div className="profile-loading"><span className="spinner" /><p aria-live="polite">Loading your profile…</p></div></main>;
  if (error && !auth.user) return <main className="profile-page" lang="en"><p className="error" role="alert">{error}</p></main>;

  const user = auth.user!;
  const isProvider = user.roles.includes('provider');
  const joined = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(new Date(user.createdAt));
  const accountLabel = user.accountStatus.replace(/_/g, ' ');

  return <main className={`profile-page ${isProvider ? 'provider-profile' : 'customer-profile'}`} lang="en">
    <div className="profile-shell">
      <section className="profile-hero">
        <div className="unwired-profile-value profile-avatar-state"><Initials name={user.displayName} /><small>Photo not connected</small></div>
        <div className="profile-identity">
          <p className="profile-kicker">{isProvider ? 'Provider profile' : 'Customer account'}</p>
          <h1>{user.displayName}</h1>
          <div className="profile-status-line"><span className="status-badge">{accountLabel}</span><span>{isProvider ? 'Service provider' : 'Customer'}</span></div>
          <p className="profile-meta"><span>{user.email}</span><span>Member since {joined}</span></p>
        </div>
        <div className="profile-actions"><button className="primary" type="button" onClick={startEditing}>Edit profile</button></div>
      </section>

      {isProvider ? <div className="profile-grid provider-grid">
        <ProfileSection title="About" className="provider-about">
          <p className="unwired-profile-value">Your public provider introduction has not been added to this account view yet.</p>
          <h3>Services &amp; pricing</h3>
          <EmptyState>No service and pricing details are available here yet.</EmptyState>
        </ProfileSection>
        <ProfileSection title="Availability" className="provider-availability">
          <EmptyState>Availability has not been added.</EmptyState>
          <div className="detail-row"><span>Next available</span><strong className="unwired-profile-value">TBC</strong></div>
        </ProfileSection>
        <ProfileSection title="Verification" className="provider-verification">
          <div className="detail-row"><span>Account status</span><strong>{accountLabel}</strong></div>
          <EmptyState>No licence or qualification details are available.</EmptyState>
        </ProfileSection>
        <ProfileSection title="Portfolio" className="provider-portfolio">
          <div className="portfolio-grid" >
            {[1, 2, 3, 4].map((item) => <div className="portfolio-placeholder unwired-profile-value" key={item}><span aria-hidden="true">＋</span><small>Project image</small></div>)}
          </div>
        </ProfileSection>
        <ProfileSection title="Customer reviews" className="provider-reviews">
          <EmptyState>No customer reviews are available yet.</EmptyState>
        </ProfileSection>
      </div> : <div className="profile-grid customer-grid">
        <ProfileSection title="Personal information" className="customer-details">
          <dl className="profile-details">
            <div><dt>Name</dt><dd>{user.displayName}</dd></div>
            <div><dt>Email</dt><dd>{user.email}</dd></div>
            <div><dt>Phone</dt><dd>{user.phone || 'Not added'}</dd></div>
            <div><dt>Account status</dt><dd>{accountLabel}</dd></div>
          </dl>
        </ProfileSection>
        <ProfileSection title="Account overview" className="customer-overview">
          <div className="overview-item"><span className="overview-icon" aria-hidden="true">✓</span><div><strong>Account active</strong><p>Your profile is ready to use.</p></div></div>
          <div className="overview-item"><span className="overview-icon muted-icon" aria-hidden="true">○</span><div><strong>Contact details</strong><p>{user.phone ? 'Phone number added.' : 'Add a phone number to complete your contact details.'}</p></div></div>
        </ProfileSection>
        <ProfileSection title="Booking activity" className="customer-activity">
          <EmptyState>Booking activity will appear here when available.</EmptyState>
        </ProfileSection>
      </div>}

      {isEditing && <div className="profile-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setIsEditing(false); }}>
        <div className="profile-modal" role="dialog" aria-modal="true">
          <button className="profile-modal-close" type="button" onClick={() => setIsEditing(false)} disabled={busy}>×</button>
          <div className="section-heading"><div><p className="profile-kicker">Account details</p><h2 id="edit-profile-title">Edit profile</h2></div><p>Keep your contact information current.</p></div>
          <form className="profile-form" onSubmit={submit}>
            <label>Display name<input ref={nameRef} minLength={2} maxLength={120} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} required /></label>
            <label>Email <span className="hint">Read only</span><input value={user.email} disabled /></label>
            <label>Phone <span className="hint">Optional</span><input type="tel" minLength={7} maxLength={32} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Add a phone number" /></label>
            <div className="profile-form-actions">
              <div>{error && <p className="error" role="alert">{error}</p>}{success && <p className="success" role="status">{success}</p>}</div>
              <div className="profile-modal-actions"><button className="secondary" type="button" onClick={() => setIsEditing(false)} disabled={busy}>Cancel</button><button className="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button></div>
            </div>
          </form>
        </div>
      </div>}
    </div>
  </main>;
}

export function ProfilePage() {
  const auth = useAuth();
  if (auth.user?.roles.includes('provider')) {
    return <EditProviderProfilePage accountMode />;
  }
  return <CustomerAccountPage />;
}
