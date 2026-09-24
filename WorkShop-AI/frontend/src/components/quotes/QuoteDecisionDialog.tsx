import { Modal } from '../Modal';
import type { ProviderProfile, Quote } from '../../types/api';
import { formatMinorCurrency } from '../../utils/currency';

interface QuoteDecisionDialogProps {
  action: 'accept' | 'reject';
  quote: Quote;
  provider: ProviderProfile;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
}

function proposedTime(quote: Quote) {
  if (!quote.proposedStartAt) return null;
  const start = new Date(quote.proposedStartAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  if (!quote.proposedEndAt) return start;
  const end = new Date(quote.proposedEndAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return `${start}–${end}`;
}

export function QuoteDecisionDialog({ action, quote, provider, busy, error, onCancel, onConfirm }: QuoteDecisionDialogProps) {
  const accepting = action === 'accept';
  const proposed = proposedTime(quote);
  return <Modal title={accepting ? 'Accept this quote?' : 'Reject this quote?'} description={accepting ? 'Accepting this quote will match the service request with this provider.' : 'This rejects only this provider quote. It does not close the service request.'} busy={busy} onClose={onCancel} footer={<><button className="secondary-action" type="button" onClick={onCancel} disabled={busy}>Cancel</button><button className={accepting ? 'primary-action' : 'danger-action'} type="button" onClick={onConfirm} disabled={busy}>{busy ? 'Processing…' : accepting ? 'Accept Quote' : 'Reject Quote'}</button></>}>
      <dl><div><dt>Provider</dt><dd>{provider.businessName}</dd></div><div><dt>Price</dt><dd>{formatMinorCurrency(quote.amountMinor, quote.currency)}</dd></div>{proposed ? <div><dt>Proposed time</dt><dd>{proposed}</dd></div> : null}</dl>
      {error ? <p className="error" role="alert">{error}</p> : null}
  </Modal>;
}
