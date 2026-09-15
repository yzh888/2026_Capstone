import { useState, type FormEvent } from 'react';
import { serviceRequestsApi } from '../../api/serviceRequests';
import type { CreateQuotePayload, Quote, ServiceRequest } from '../../types/api';
import { messageForError } from '../../utils/errors';
import { currencyFractionDigits, majorToMinorUnits } from '../../utils/quoteRequest';

interface ProviderQuoteFormProps {
  request: ServiceRequest;
  onSubmitted: (quote: Quote) => void;
}

interface QuoteDraft {
  price: string;
  message: string;
  expiresAt: string;
  proposedStartAt: string;
  proposedEndAt: string;
}

type QuoteErrors = Partial<Record<keyof QuoteDraft, string>>;

function localDateTimeValueToIso(value: string) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function minimumDateTimeValue() {
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000);
  return now.toISOString().slice(0, 16);
}

export function ProviderQuoteForm({ request, onSubmitted }: ProviderQuoteFormProps) {
  const [draft, setDraft] = useState<QuoteDraft>({ price: '', message: '', expiresAt: '', proposedStartAt: '', proposedEndAt: '' });
  const [errors, setErrors] = useState<QuoteErrors>({});
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'submitting' | 'error'>('idle');
  const [submitError, setSubmitError] = useState('');

  const update = (field: keyof QuoteDraft, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setSubmitError('');
  };

  const validate = () => {
    const next: QuoteErrors = {};
    const amountMinor = majorToMinorUnits(draft.price, currencyFractionDigits(request.currency));
    if (amountMinor == null || amountMinor <= 0) next.price = 'Enter a valid positive quote price.';
    if (draft.message.trim().length > 3000) next.message = 'Quote description must be 3,000 characters or fewer.';

    const expiresAt = localDateTimeValueToIso(draft.expiresAt);
    if (draft.expiresAt && (!expiresAt || new Date(expiresAt) <= new Date())) next.expiresAt = 'Quote expiry must be in the future.';

    const hasStart = Boolean(draft.proposedStartAt);
    const hasEnd = Boolean(draft.proposedEndAt);
    if (hasStart !== hasEnd) {
      const message = 'Enter both alternative start and end times, or leave both blank.';
      if (!hasStart) next.proposedStartAt = message;
      if (!hasEnd) next.proposedEndAt = message;
    } else if (hasStart && hasEnd) {
      const start = localDateTimeValueToIso(draft.proposedStartAt);
      const end = localDateTimeValueToIso(draft.proposedEndAt);
      if (!start) next.proposedStartAt = 'Enter a valid alternative start time.';
      if (!end) next.proposedEndAt = 'Enter a valid alternative end time.';
      if (start && end && end <= start) next.proposedEndAt = 'Alternative end time must be later than the start time.';
    }
    return { next, amountMinor, expiresAt };
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitStatus === 'submitting') return;
    const { next, amountMinor, expiresAt } = validate();
    setErrors(next);
    if (Object.keys(next).length || amountMinor == null) return;

    const payload: CreateQuotePayload = {
      amountMinor,
      currency: request.currency,
      message: draft.message.trim() || null,
      proposedStartAt: localDateTimeValueToIso(draft.proposedStartAt),
      proposedEndAt: localDateTimeValueToIso(draft.proposedEndAt),
      expiresAt,
    };
    setSubmitStatus('submitting');
    setSubmitError('');
    try {
      const { quote } = await serviceRequestsApi.createQuote(request.id, payload);
      onSubmitted(quote);
    } catch (caught) {
      setSubmitStatus('error');
      setSubmitError(messageForError(caught));
    }
  };

  return <form className="provider-quote-form" onSubmit={submit} noValidate>
    <div className="card-heading"><div><p className="business-kicker">Formal quote</p><h2>Send a quote</h2><p>Set your price and optionally suggest a different service time.</p></div></div>
    <label className="quote-field" htmlFor="quote-price"><span>Quote price ({request.currency})</span><input id="quote-price" type="number" min="0.01" step="0.01" value={draft.price} onChange={(event) => update('price', event.target.value)} aria-invalid={Boolean(errors.price)} />{errors.price ? <small className="error-copy">{errors.price}</small> : null}</label>
    <label className="quote-field" htmlFor="quote-description"><span>Quote description <em>Optional</em></span><textarea id="quote-description" rows={5} maxLength={3000} value={draft.message} onChange={(event) => update('message', event.target.value)} placeholder="Explain the work included, pricing, and any additional notes." />{errors.message ? <small className="error-copy">{errors.message}</small> : null}<small className="field-count">{draft.message.length} / 3,000</small></label>
    <label className="quote-field" htmlFor="quote-expiry"><span>Quote expiry <em>Optional</em></span><input id="quote-expiry" type="datetime-local" min={minimumDateTimeValue()} value={draft.expiresAt} onChange={(event) => update('expiresAt', event.target.value)} aria-invalid={Boolean(errors.expiresAt)} />{errors.expiresAt ? <small className="error-copy">{errors.expiresAt}</small> : null}</label>
    <fieldset className="quote-time-fieldset"><legend>Suggest another time <em>Optional</em></legend><p>Both fields are required when proposing an alternative time.</p><div className="quote-time-grid">
      <label className="quote-field" htmlFor="quote-proposed-start"><span>Alternative start</span><input id="quote-proposed-start" type="datetime-local" value={draft.proposedStartAt} onChange={(event) => update('proposedStartAt', event.target.value)} aria-invalid={Boolean(errors.proposedStartAt)} />{errors.proposedStartAt ? <small className="error-copy">{errors.proposedStartAt}</small> : null}</label>
      <label className="quote-field" htmlFor="quote-proposed-end"><span>Alternative end</span><input id="quote-proposed-end" type="datetime-local" value={draft.proposedEndAt} onChange={(event) => update('proposedEndAt', event.target.value)} aria-invalid={Boolean(errors.proposedEndAt)} />{errors.proposedEndAt ? <small className="error-copy">{errors.proposedEndAt}</small> : null}</label>
    </div></fieldset>
    {submitError ? <p className="error" role="alert">{submitError}</p> : null}
    <div className="quote-form-actions"><button className="primary-action" type="submit" disabled={submitStatus === 'submitting'}>{submitStatus === 'submitting' ? 'Sending quote…' : 'Send Quote'}</button></div>
  </form>;
}
