import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatLocale } from '../i18n';
import { userApi } from '../api/user';
import { useAuth } from '../auth/AuthContext';
import { userMessageText, type UserMessage } from '../utils/errors';
import { focusFirstInvalid, invalidFieldProps, type FieldErrors } from '../utils/formValidation';
import { FieldError } from '../components/FieldError';
import { EditProviderProfilePage } from './EditProviderProfilePage';
import { ProviderServicesPage } from './ProviderServicesPage';
import { ProviderAvailabilityPage } from './ProviderAvailabilityPage';
import type { ProviderProfile } from '../types/api';
import { BookingCard, BookingFailure, useBookingMetadata, useBookings } from '../components/bookings/BookingShared';

function ProfileSection({ title, className = '', children }: { title: string; className?: string; children: ReactNode }) {
  return <section className={`profile-card ${className}`}><h2>{title}</h2>{children}</section>;
}

function Initials({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'WA';
  return <div className="profile-avatar">{initials}</div>;
}

const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

function avatarValidationMessage(file: File): UserMessage | null {
  if (!AVATAR_TYPES.includes(file.type)) return { key: 'profile.upload.imageType' };
  if (file.size > AVATAR_MAX_BYTES) return { key: 'profile.upload.imageTooLarge' };
  return null;
}

type ProfileField = 'displayName' | 'phone';
const PROFILE_FIELD_IDS: Record<ProfileField, string> = { displayName: 'profile-display-name', phone: 'profile-phone' };

function validateProfile(form: Record<ProfileField, string>): FieldErrors<ProfileField> {
  const errors: FieldErrors<ProfileField> = {};
  if (form.displayName.trim().length < 2) errors.displayName = { key: 'errors.field.displayName' };
  const phone = form.phone.trim();
  if (phone && phone.length < 7) errors.phone = { key: 'errors.field.phone' };
  return errors;
}

function EmptyState({ children }: { children: ReactNode }) {
  return <p className="profile-empty">{children}</p>;
}

function CustomerBookingActivity() {
  const { t } = useTranslation();
  const { items, loading, error, refresh } = useBookings('customer');
  const activity = items?.slice().sort((a, b) => {
    const activeA = !['completed', 'cancelled'].includes(a.status) && new Date(a.startsAt).getTime() >= Date.now();
    const activeB = !['completed', 'cancelled'].includes(b.status) && new Date(b.startsAt).getTime() >= Date.now();
    if (activeA !== activeB) return activeA ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
  }).slice(0, 3);
  const metadata = useBookingMetadata(activity, 'customer');
  return <ProfileSection title={t('profile.customer.bookingActivity')} className="customer-activity">
    <BookingFailure message={error} retry={refresh} />
    {!items && loading && <p role="status">{t('profile.customer.loadingBookings')}</p>}
    {items && !error && activity?.length === 0 && <EmptyState>{t('profile.customer.noBookings')}</EmptyState>}
    {activity?.map((booking) => <BookingCard key={booking.id} booking={booking} role="customer" metadata={metadata} />)}
    {items && !error && <Link className="secondary-action" to="/customer/bookings">{t('profile.customer.viewAllBookings')}</Link>}
  </ProfileSection>;
}

function CustomerAccountPage() {
  const { t } = useTranslation();
  const auth = useAuth();
  const nameRef = useRef<HTMLInputElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [form, setForm] = useState({ displayName: '', phone: '' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<UserMessage | null>(null);
  const [success, setSuccess] = useState<UserMessage | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<ProfileField>>({});
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<UserMessage | null>(null);

  useEffect(() => {
    let active = true;
    userApi.getProfile().then(({ user }) => {
      if (!active) return;
      auth.updateUser(user);
      setForm({ displayName: user.displayName, phone: user.phone || '' });
    }).catch((caught) => { if (active) setError({ error: caught }); }).finally(() => { if (active) setLoading(false); });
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
    event.preventDefault(); setError(null); setSuccess(null);
    const errors = validateProfile(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length) { focusFirstInvalid(PROFILE_FIELD_IDS, errors); return; }
    setBusy(true);
    try {
      const { user } = await userApi.updateProfile({ displayName: form.displayName, phone: form.phone.trim() || null });
      auth.updateUser(user); setForm({ displayName: user.displayName, phone: user.phone || '' }); setSuccess({ key: 'profile.customer.saved' }); setIsEditing(false);
    } catch (caught) {
      setError({ error: caught });
    } finally { setBusy(false); }
  };

  const changeAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const invalid = avatarValidationMessage(file);
    setAvatarError(invalid);
    if (invalid) return;
    setAvatarBusy(true);
    try {
      const { user } = await userApi.uploadAvatar(file);
      auth.updateUser(user);
    } catch (caught) {
      setAvatarError({ error: caught });
    } finally { setAvatarBusy(false); }
  };

  const removeAvatar = async () => {
    setAvatarError(null); setAvatarBusy(true);
    try {
      const { user } = await userApi.removeAvatar();
      auth.updateUser(user);
    } catch (caught) {
      setAvatarError({ error: caught });
    } finally { setAvatarBusy(false); }
  };

  const change = (field: ProfileField, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };

  const startEditing = () => {
    setSuccess(null);
    setFieldErrors({});
    setIsEditing(true);
  };

  if (loading) return <main className="profile-page"><div className="profile-loading"><span className="spinner" /><p aria-live="polite">{t('profile.customer.loading')}</p></div></main>;
  if (error && !auth.user) return <main className="profile-page"><p className="error" role="alert">{userMessageText(error)}</p></main>;

  const user = auth.user!;
  const joined = new Intl.DateTimeFormat(formatLocale(), { month: 'long', year: 'numeric' }).format(new Date(user.createdAt));
  const accountLabel = t(`profile.accountStatus.${user.accountStatus}`, { defaultValue: user.accountStatus.replace(/_/g, ' ') });

  return <main className="profile-page customer-profile">
    <div className="profile-shell">
      <section className="profile-hero">
        <div className="profile-avatar-state">
          {user.profileImageUrl
            ? <img className="profile-avatar profile-avatar-image" src={user.profileImageUrl} alt={t('profile.customer.photoAlt')} />
            : <Initials name={user.displayName} />}
          <div className="profile-avatar-actions">
            <label className={`upload-button${avatarBusy ? ' is-busy' : ''}`}>
              {avatarBusy ? t('profile.customer.uploading') : user.profileImageUrl ? t('profile.customer.changePhoto') : t('profile.customer.addPhoto')}
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={changeAvatar} disabled={avatarBusy} aria-label={t('profile.customer.uploadPhotoLabel')} />
            </label>
            {user.profileImageUrl && <button className="text-danger" type="button" onClick={removeAvatar} disabled={avatarBusy}>{t('profile.customer.remove')}</button>}
          </div>
          {avatarError ? <small className="profile-avatar-error" role="alert">{userMessageText(avatarError)}</small> : <small>{t('profile.customer.photoHint')}</small>}
        </div>
        <div className="profile-identity">
          <p className="profile-kicker">{t('profile.customer.kicker')}</p>
          <h1>{user.displayName}</h1>
          <div className="profile-status-line"><span className="status-badge">{accountLabel}</span><span>{t('profile.customer.roleCustomer')}</span></div>
          <p className="profile-meta"><span>{user.email}</span><span>{t('profile.customer.memberSince', { date: joined })}</span></p>
        </div>
        <div className="profile-actions"><button className="primary" type="button" onClick={startEditing}>{t('profile.customer.editProfile')}</button></div>
      </section>

      <div className="profile-grid customer-grid">
        <ProfileSection title={t('profile.customer.personalInformation')} className="customer-details">
          <dl className="profile-details">
            <div><dt>{t('profile.customer.name')}</dt><dd>{user.displayName}</dd></div>
            <div><dt>{t('profile.customer.email')}</dt><dd>{user.email}</dd></div>
            <div><dt>{t('profile.customer.phone')}</dt><dd>{user.phone || t('profile.customer.notAdded')}</dd></div>
            <div><dt>{t('profile.customer.accountStatus')}</dt><dd>{accountLabel}</dd></div>
          </dl>
        </ProfileSection>
        <ProfileSection title={t('profile.customer.accountOverview')} className="customer-overview">
          <div className="overview-item"><span className="overview-icon" aria-hidden="true">✓</span><div><strong>{t('profile.customer.accountActive')}</strong><p>{t('profile.customer.profileReady')}</p></div></div>
          <div className="overview-item"><span className="overview-icon muted-icon" aria-hidden="true">○</span><div><strong>{t('profile.customer.contactDetails')}</strong><p>{user.phone ? t('profile.customer.phoneAdded') : t('profile.customer.addPhonePrompt')}</p></div></div>
        </ProfileSection>
        <CustomerBookingActivity />
      </div>

      {isEditing && <div className="profile-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setIsEditing(false); }}>
        <div className="profile-modal" role="dialog" aria-modal="true">
          <button className="profile-modal-close" type="button" onClick={() => setIsEditing(false)} disabled={busy}>×</button>
          <div className="section-heading"><div><p className="profile-kicker">{t('profile.customer.accountDetails')}</p><h2 id="edit-profile-title">{t('profile.customer.editProfile')}</h2></div><p>{t('profile.customer.keepCurrent')}</p></div>
          <form className="profile-form" onSubmit={submit} noValidate>
            <label>{t('profile.customer.displayName')}<input ref={nameRef} {...invalidFieldProps(PROFILE_FIELD_IDS.displayName, fieldErrors.displayName)} minLength={2} maxLength={120} value={form.displayName} onChange={(e) => change('displayName', e.target.value)} required /></label>
            <FieldError inputId={PROFILE_FIELD_IDS.displayName} error={fieldErrors.displayName} />
            <label>{t('profile.customer.email')} <span className="hint">{t('profile.customer.readOnly')}</span><input value={user.email} disabled /></label>
            <label>{t('profile.customer.phone')} <span className="hint">{t('profile.customer.optional')}</span><input {...invalidFieldProps(PROFILE_FIELD_IDS.phone, fieldErrors.phone)} type="tel" minLength={7} maxLength={32} value={form.phone} onChange={(e) => change('phone', e.target.value)} placeholder={t('profile.customer.phonePlaceholder')} /></label>
            <FieldError inputId={PROFILE_FIELD_IDS.phone} error={fieldErrors.phone} />
            <div className="profile-form-actions">
              <div>{error && <p className="error" role="alert">{userMessageText(error)}</p>}{success && <p className="success" role="status">{userMessageText(success)}</p>}</div>
              <div className="profile-modal-actions"><button className="secondary" type="button" onClick={() => setIsEditing(false)} disabled={busy}>{t('profile.customer.cancel')}</button><button className="primary" type="submit" disabled={busy}>{busy ? t('profile.customer.saving') : t('profile.customer.saveProfile')}</button></div>
            </div>
          </form>
        </div>
      </div>}
    </div>
  </main>;
}

export function ProfilePage({ workspace = 'customer' }: { workspace?: 'customer' | 'provider' }) {
  if (workspace === 'provider') {
    return <ProviderAccountPage />;
  }
  return <CustomerAccountPage />;
}

function ProviderAccountPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const sectionFromHash = () => window.location.hash === '#availability' ? 'availability' : window.location.hash === '#services' ? 'services' : 'profile';
  const [section, setSection] = useState(sectionFromHash);
  const [provider, setProvider] = useState<ProviderProfile | null>(null);
  useEffect(() => {
    setSection(location.hash === '#availability' ? 'availability' : location.hash === '#services' ? 'services' : 'profile');
  }, [location.hash]);
  useEffect(() => {
    const sync = () => setSection(sectionFromHash());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const select = (next: 'profile' | 'services' | 'availability') => {
    window.history.replaceState(null, '', `/provider/account#${next}`);
    setSection(next);
  };
  return <main className="provider-account-page">
    <header className="provider-account-header">
      <div>
        <p className="business-kicker">{t('profile.providerAccount.kicker')}</p>
        <h1>{t('profile.providerAccount.title')}</h1>
        <p>{t('profile.providerAccount.intro')}</p>
      </div>
      {provider && <Link className="secondary-action" to={`/providers/${provider.id}`}>{t('profile.providerAccount.previewPublic')}</Link>}
    </header>
    <div className="provider-account-tabs" role="tablist" aria-label={t('profile.providerAccount.tabsLabel')}>
      <button type="button" role="tab" aria-selected={section === 'profile'} onClick={() => select('profile')}>{t('profile.providerAccount.tabProfile')}</button>
      <button type="button" role="tab" aria-selected={section === 'services'} onClick={() => select('services')}>{t('profile.providerAccount.tabServices')}</button>
      <button type="button" role="tab" aria-selected={section === 'availability'} onClick={() => select('availability')}>{t('profile.providerAccount.tabHours')}</button>
    </div>
    {section === 'profile' && <EditProviderProfilePage accountMode embedded onProviderLoaded={setProvider} />}
    {section === 'services' && <ProviderServicesPage embedded />}
    {section === 'availability' && <ProviderAvailabilityPage embedded />}
  </main>;
}
