import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { effectiveWorkspace } from '../../auth/role';
import type { ProviderProfile, Service } from '../../types/api';
import { onboardingKey, useDismissed } from './useDismissed';
import { profileProgress, serviceProgress, verificationCopy } from './progress';
import './onboarding.css';

export function CustomerWelcome({ onFind }: { onFind?: () => void }) {
  const { user } = useAuth();
  if (!user || effectiveWorkspace(user) !== 'customer') return null;
  return <CustomerIntroduction key={user.id} userId={user.id} onFind={onFind} />;
}
function CustomerIntroduction({ userId, onFind }: { userId: string; onFind?: () => void }) {
  const { dismissed, dismiss } = useDismissed(onboardingKey(userId, 'customer'));
  if (dismissed) return null;
  return <section className="onboarding-card" aria-label="Find your first local service"><div><h2>Find your first local service</h2><p>Search for a service, compare providers and request a quote.</p></div><div className="onboarding-actions">
    {onFind ? <button type="button" className="primary-action" onClick={onFind}>Find services</button> : <Link className="primary-action" to="/customer/search">Find services</Link>}
    <button type="button" className="secondary-action" onClick={dismiss}>Dismiss</button>
  </div></section>;
}

export function ProviderGettingStarted({ provider, activeTotal, services = [] }: { provider: ProviderProfile; activeTotal: number | null; services?: Service[] }) {
  const { user } = useAuth();
  if (!user || effectiveWorkspace(user) !== 'provider' || provider.userId !== user.id) return null;
  return <ProviderIntroduction key={`${user.id}:${provider.id}`} provider={provider} activeTotal={activeTotal} hasService={services.some(service => service.providerId === provider.id)} userId={user.id} name={user.displayName} accountStatus={user.accountStatus} />;
}
function ProviderIntroduction(props: { provider: ProviderProfile; activeTotal: number | null; hasService: boolean; userId: string; name: string; accountStatus: string }) {
  const { dismissed, dismiss } = useDismissed(onboardingKey(props.userId, 'provider'));
  return dismissed ? null : <ProviderSteps {...props} dismiss={dismiss} />;
}
function ProviderSteps({ provider, activeTotal, hasService, name, accountStatus, dismiss }: { provider: ProviderProfile; activeTotal: number | null; hasService: boolean; name: string; accountStatus: string; dismiss: () => void }) {
  const profile = profileProgress(provider, name);
  const services = serviceProgress([hasService ? 1 : activeTotal, null, null, null], provider, accountStatus);
  const completed = profile === 'completed' && services === 'completed';
  return <section className="onboarding-card" aria-label="Get started">
    <div className="onboarding-heading"><h2>{completed ? 'Your business basics are ready' : 'Get started'}</h2><button type="button" className="secondary-action" onClick={dismiss} aria-label="Dismiss provider introduction">Dismiss</button></div>
    {completed ? <p>Business profile and first service: Completed. Created services may still be drafts or unpublished.</p> : <ol className="onboarding-steps">
      <li><div><strong>Complete your business profile</strong><p>{profile === 'completed' ? 'Completed' : 'Check the required business name and account details.'}</p></div><Link to="/provider/account#profile">{profile === 'completed' ? 'View profile' : 'Complete profile'}</Link></li>
      <li><div><strong>Create your first service</strong><p>{services === 'completed' ? 'Completed — a service has been created; it may be unpublished.' : services === 'incomplete' ? 'No services created yet.' : 'Service creation progress cannot be confirmed from this overview. You can still create or manage services.'}</p></div><Link to={services === 'completed' ? '/provider/account#services' : '/provider/services/new'}>{services === 'completed' ? 'Manage services' : 'Create a service'}</Link>{services === 'unknown' && <Link to="/provider/account#services">Manage services</Link>}</li>
    </ol>}
    <div className="onboarding-verification"><p>{verificationCopy(provider.verificationStatus)}</p><Link to="/provider/account#profile">View profile and certificates</Link></div>
    <small>Dismissal is saved only on this device/browser. Verification is separate from these business basics.</small>
  </section>;
}
