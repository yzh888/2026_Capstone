import { useTranslation } from 'react-i18next';

export function LoadingScreen() {
  const { t } = useTranslation();
  return <main className="center-card" aria-live="polite"><div className="spinner" aria-hidden="true" /><p>{t('loadingAccount')}</p></main>;
}
