import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import { dashboardPath } from '../auth/role';

export function ForbiddenPage() {
  const { user } = useAuth();
  const { t } = useTranslation();
  return <main className="center-card"><p className="eyebrow">403</p><h1>{t('forbidden.title')}</h1><p>{t('forbidden.copy')}</p><Link className="button-link" to={user ? dashboardPath(user) : '/login'}>{t('forbidden.back')}</Link></main>;
}
