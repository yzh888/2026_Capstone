import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { serviceRequestsApi } from '../../api/serviceRequests';
import type { CreateQuotePayload, Quote, ServiceRequest } from '../../types/api';
import { userMessageText, type UserMessage } from '../../utils/errors';
import { focusFirstInvalid, invalidFieldProps } from '../../utils/formValidation';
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

type QuoteErrors = Partial<Record<keyof QuoteDraft, UserMessage>>;

const QUOTE_FIELD_IDS: Record<keyof QuoteDraft, string> = {
  price: 'quote-price',
  message: 'quote-description',
  expiresAt: 'quote-expiry',
  proposedStartAt: 'quote-proposed-start',
  proposedEndAt: 'quote-proposed-end',
};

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
  const { t } = useTranslation();
  const [draft, setDraft] = useState<QuoteDraft>({ price: '', message: '', expiresAt: '', proposedStartAt: '', proposedEndAt: '' });
  const [errors, setErrors] = useState<QuoteErrors>({});
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'submitting' | 'error'>('idle');
  const [submitError, setSubmitError] = useState<UserMessage | null>(null);

  const update = (field: keyof QuoteDraft, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setSubmitError(null);
  };

  const validate = () => {
    const next: QuoteErrors = {};
    const amountMinor = majorToMinorUnits(draft.price, currencyFractionDigits(request.currency));
    if (amountMinor == null || amountMinor <= 0) next.price = { key: 'requests.quoteForm.invalidPrice' };
    if (draft.message.trim().length > 3000) next.message = { key: 'requests.quoteForm.descriptionTooLong' };

    const expiresAt = localDateTimeValueToIso(draft.expiresAt);
    if (draft.expiresAt && (!expiresAt || new Date(expiresAt) <= new Date())) next.expiresAt = { key: 'requests.quoteForm.expiryInPast' };

    const hasStart = Boolean(draft.proposedStartAt);
    const hasEnd = Boolean(draft.proposedEndAt);
    if (hasStart !== hasEnd) {
      const message = { key: 'requests.quoteForm.bothTimes' };
      if (!hasStart) next.proposedStartAt = message;
      if (!hasEnd) next.proposedEndAt = message;
    } else if (hasStart && hasEnd) {
      const start = localDateTimeValueToIso(draft.proposedStartAt);
      const end = localDateTimeValueToIso(draft.proposedEndAt);
      if (!start) next.proposedStartAt = { key: 'requests.quoteForm.invalidStart' };
      if (!end) next.proposedEndAt = { key: 'requests.quoteForm.invalidEnd' };
      if (start && end && end <= start) next.proposedEndAt = { key: 'requests.quoteForm.endBeforeStart' };
    }
    return { next, amountMinor, expiresAt };
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitStatus === 'submitting') return;
    const { next, amountMinor, expiresAt } = validate();
    setErrors(next);
    if (Object.keys(next).length || amountMinor == null) {
      focusFirstInvalid(QUOTE_FIELD_IDS, next);
      return;
    }

    const payload: CreateQuotePayload = {
      amountMinor,
      currency: request.currency,
      message: draft.message.trim() || null,
      proposedStartAt: localDateTimeValueToIso(draft.proposedStartAt),
      proposedEndAt: localDateTimeValueToIso(draft.proposedEndAt),
      expiresAt,
    };
    setSubmitStatus('submitting');
    setSubmitError(null);
    try {
      const { quote } = await serviceRequestsApi.createQuote(request.id, payload);
      onSubmitted(quote);
    } catch (caught) {
      setSubmitStatus('error');
      setSubmitError({ error: caught });
    }
  };

  return <form className="provider-quote-form" onSubmit={submit} noValidate>
    <div className="card-heading"><div><p className="business-kicker">{t('requests.quoteForm.kicker')}</p><h2>{t('requests.quoteForm.title')}</h2><p>{t('requests.quoteForm.subtitle')}</p></div></div>
    <label className="quote-field" htmlFor="quote-price"><span>{t('requests.quoteForm.price', { currency: request.currency })}</span><input {...invalidFieldProps(QUOTE_FIELD_IDS.price, errors.price)} type="number" min="0.01" step="0.01" value={draft.price} onChange={(event) => update('price', event.target.value)} />{errors.price ? <small id="quote-price-error" className="error-copy">{userMessageText(errors.price)}</small> : null}</label>
    <label className="quote-field" htmlFor="quote-description"><span>{t('requests.quoteForm.description')} <em>{t('requests.quoteForm.optional')}</em></span><textarea {...invalidFieldProps(QUOTE_FIELD_IDS.message, errors.message)} rows={5} maxLength={3000} value={draft.message} onChange={(event) => update('message', event.target.value)} placeholder={t('requests.quoteForm.descriptionPlaceholder')} />{errors.message ? <small id="quote-description-error" className="error-copy">{userMessageText(errors.message)}</small> : null}<small className="field-count">{t('requests.quoteForm.characterCount', { length: draft.message.length })}</small></label>
    <label className="quote-field" htmlFor="quote-expiry"><span>{t('requests.quoteForm.expiry')} <em>{t('requests.quoteForm.optional')}</em></span><input {...invalidFieldProps(QUOTE_FIELD_IDS.expiresAt, errors.expiresAt)} type="datetime-local" min={minimumDateTimeValue()} value={draft.expiresAt} onChange={(event) => update('expiresAt', event.target.value)} />{errors.expiresAt ? <small id="quote-expiry-error" className="error-copy">{userMessageText(errors.expiresAt)}</small> : null}</label>
    <fieldset className="quote-time-fieldset"><legend>{t('requests.quoteForm.suggestTime')} <em>{t('requests.quoteForm.optional')}</em></legend><p>{t('requests.quoteForm.suggestTimeHelp')}</p><div className="quote-time-grid">
      <label className="quote-field" htmlFor="quote-proposed-start"><span>{t('requests.quoteForm.alternativeStart')}</span><input {...invalidFieldProps(QUOTE_FIELD_IDS.proposedStartAt, errors.proposedStartAt)} type="datetime-local" value={draft.proposedStartAt} onChange={(event) => update('proposedStartAt', event.target.value)} />{errors.proposedStartAt ? <small id="quote-proposed-start-error" className="error-copy">{userMessageText(errors.proposedStartAt)}</small> : null}</label>
      <label className="quote-field" htmlFor="quote-proposed-end"><span>{t('requests.quoteForm.alternativeEnd')}</span><input {...invalidFieldProps(QUOTE_FIELD_IDS.proposedEndAt, errors.proposedEndAt)} type="datetime-local" value={draft.proposedEndAt} onChange={(event) => update('proposedEndAt', event.target.value)} />{errors.proposedEndAt ? <small id="quote-proposed-end-error" className="error-copy">{userMessageText(errors.proposedEndAt)}</small> : null}</label>
    </div></fieldset>
    {submitError ? <p className="error" role="alert">{userMessageText(submitError)}</p> : null}
    <div className="quote-form-actions"><button className="primary-action" type="submit" disabled={submitStatus === 'submitting'}>{submitStatus === 'submitting' ? t('requests.quoteForm.sending') : t('requests.quoteForm.send')}</button></div>
  </form>;
}
