import { useTranslation } from 'react-i18next';
import type { AiRecommendation } from '../../types/aiV3';
import { formatLocale } from '../../i18n';

export function EvidenceDetails({ recommendation }: { recommendation: AiRecommendation }) {
  const { t } = useTranslation();
  return <details className="assistant-evidence"><summary>{t('assistant.evidence.summary')}</summary>
    <p>{t('assistant.evidence.observed')} <time dateTime={recommendation.observed_at}>{new Date(recommendation.observed_at).toLocaleString(formatLocale())}</time></p>
    <p>{t('assistant.evidence.expiry')} <time dateTime={recommendation.expires_at}>{new Date(recommendation.expires_at).toLocaleString(formatLocale())}</time></p>
  </details>;
}
