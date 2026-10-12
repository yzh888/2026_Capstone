import { useTranslation } from 'react-i18next';
import { Modal } from '../Modal';
import { formatLocale } from '../../i18n';
import type { ProviderProfile, Quote } from '../../types/api';
import { formatMinorCurrency } from '../../utils/currency';
import { userMessageText, type UserMessage } from '../../utils/errors';

interface QuoteDecisionDialogProps {
  action: 'accept' | 'reject';
  quote: Quote;
  provider: ProviderProfile;
  busy: boolean;
  error: UserMessage | null;
  onCancel: () => void;
  onConfirm: () => void;
}

function proposedTime(quote: Quote) {
  if (!quote.proposedStartAt) return null;
  const start = new Date(quote.proposedStartAt).toLocaleString(formatLocale(), { dateStyle: 'medium', timeStyle: 'short' });
  if (!quote.proposedEndAt) return start;
  const end = new Date(quote.proposedEndAt).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' });
  return `${start}–${end}`;
}

export function QuoteDecisionDialog({ action, quote, provider, busy, error, onCancel, onConfirm }: QuoteDecisionDialogProps) {
  const { t } = useTranslation();
  const accepting = action === 'accept';
  const proposed = proposedTime(quote);
  return <Modal title={accepting ? t('requests.decision.acceptTitle') : t('requests.decision.rejectTitle')} description={accepting ? t('requests.decision.acceptDescription') : t('requests.decision.rejectDescription')} busy={busy} onClose={onCancel} footer={<><button className="secondary-action" type="button" onClick={onCancel} disabled={busy}>{t('requests.decision.cancel')}</button><button className={accepting ? 'primary-action' : 'danger-action'} type="button" onClick={onConfirm} disabled={busy}>{busy ? t('requests.decision.processing') : accepting ? t('requests.decision.acceptQuote') : t('requests.decision.rejectQuote')}</button></>}>
      <dl><div><dt>{t('requests.decision.provider')}</dt><dd>{provider.businessName}</dd></div><div><dt>{t('requests.decision.price')}</dt><dd>{formatMinorCurrency(quote.amountMinor, quote.currency)}</dd></div>{proposed ? <div><dt>{t('requests.decision.proposedTime')}</dt><dd>{proposed}</dd></div> : null}</dl>
      {error ? <p className="error" role="alert">{userMessageText(error)}</p> : null}
  </Modal>;
}
