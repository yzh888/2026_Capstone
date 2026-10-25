import { useTranslation } from 'react-i18next';

export function LoadingScreen({ message }: { message?: string }) {
  const { t } = useTranslation();
  return <main className="center-card" aria-live="polite" aria-busy="true"><div className="spinner" aria-hidden="true" /><p>{message ?? t('loadingAccount')}</p></main>;
}
