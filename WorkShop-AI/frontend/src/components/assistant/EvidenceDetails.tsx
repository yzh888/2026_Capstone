import { useTranslation } from 'react-i18next';
import type { AiRecommendation } from '../../types/aiV3';
import { formatLocale } from '../../i18n';

/** `inline` renders the timestamps without their own disclosure, for use inside an already expandable card section. */
export function EvidenceDetails({ recommendation, inline = false }: { recommendation: AiRecommendation; inline?: boolean }) {
  const { t } = useTranslation();
  const times = <>
    <p>{t('assistant.evidence.observed')} <time dateTime={recommendation.observed_at}>{new Date(recommendation.observed_at).toLocaleString(formatLocale())}</time></p>
    <p>{t('assistant.evidence.expiry')} <time dateTime={recommendation.expires_at}>{new Date(recommendation.expires_at).toLocaleString(formatLocale())}</time></p>
  </>;
  if (inline) return <div className="assistant-evidence" aria-label={t('assistant.evidence.summary')}>{times}</div>;
  return <details className="assistant-evidence"><summary>{t('assistant.evidence.summary')}</summary>{times}</details>;
}
