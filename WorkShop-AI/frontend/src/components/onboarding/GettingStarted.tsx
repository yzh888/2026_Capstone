import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/AuthContext';
import { effectiveWorkspace } from '../../auth/role';
import type { ProviderProfile, Service } from '../../types/api';
import './onboarding.css';

export function ProviderGettingStarted({ provider }: { provider: ProviderProfile; activeTotal: number | null; services?: Service[] }) {
  const { user } = useAuth();
  const { t } = useTranslation();
  if (!user || effectiveWorkspace(user) !== 'provider' || provider.userId !== user.id) return null;
  return <button type="button" className="provider-tour-replay" onClick={() => window.dispatchEvent(new Event('provider-tour:start'))}>
    <span aria-hidden="true">↗</span> {t('providerWorkspace.tour.replay')}
  </button>;
}
