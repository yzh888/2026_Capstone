// Quote form checks for the provider quote form. Errors are stored as translation keys
// so a visible error follows a language switch; the amount is always sent in minor units.

export interface QuoteDraft {
  amount: string;
  message: string;
  expiresAt: Date | null;
  proposedStartAt: Date | null;
  proposedEndAt: Date | null;
}

export type QuoteFieldError = { key: string; values?: Record<string, string | number> };
export type QuoteErrors = Partial<Record<keyof QuoteDraft, QuoteFieldError>>;

export const QUOTE_MESSAGE_LIMIT = 3000;

export function currencyFractionDigits(currency: string) {
  try {
    return (
      new Intl.NumberFormat('en', { style: 'currency', currency })
        .resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

/** Turns "150.5" (or "150,5", as a Turkish keyboard types it) into integer minor units. */
export function majorToMinorUnits(value: string, fractionDigits: number) {
  const match = /^(\d+)(?:[.,](\d+))?$/.exec(value.trim());
  if (!match || (match[2]?.length ?? 0) > fractionDigits) return null;

  const scale = 10 ** fractionDigits;
  const whole = Number(match[1]);
  const fractional = Number((match[2] ?? '').padEnd(fractionDigits, '0') || '0');
  const result = whole * scale + fractional;
  return Number.isSafeInteger(result) ? result : null;
}

export function validateQuoteDraft(draft: QuoteDraft, currency: string, now = new Date()) {
  const errors: QuoteErrors = {};
  const fractionDigits = currencyFractionDigits(currency);
  const amountMinor = majorToMinorUnits(draft.amount, fractionDigits);

  if (amountMinor == null || amountMinor <= 0) {
    errors.amount = { key: 'providerWorkspace.quote.amountInvalid', values: { digits: fractionDigits } };
  }
  if (draft.message.trim().length > QUOTE_MESSAGE_LIMIT) {
    errors.message = { key: 'requests.quoteForm.descriptionTooLong' };
  }
  if (draft.expiresAt && draft.expiresAt <= now) {
    errors.expiresAt = { key: 'requests.quoteForm.expiryInPast' };
  }

  const hasStart = Boolean(draft.proposedStartAt);
  const hasEnd = Boolean(draft.proposedEndAt);
  if (hasStart !== hasEnd) {
    const bothTimes = { key: 'requests.quoteForm.bothTimes' };
    if (!hasStart) errors.proposedStartAt = bothTimes;
    if (!hasEnd) errors.proposedEndAt = bothTimes;
  } else if (
    draft.proposedStartAt &&
    draft.proposedEndAt &&
    draft.proposedEndAt <= draft.proposedStartAt
  ) {
    errors.proposedEndAt = { key: 'requests.quoteForm.endBeforeStart' };
  }

  return { amountMinor, errors, valid: Object.keys(errors).length === 0 };
}
