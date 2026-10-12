import { formatLocale } from '../i18n';

// English writes the lira as "TRY" unless the narrow symbol is requested. Other
// currencies keep the standard symbol, which tells dollars apart (US$, CA$, A$).
function currencyDisplay(currency: string) {
  return currency.toUpperCase() === 'TRY' ? 'narrowSymbol' : 'symbol';
}

export function formatMinorCurrency(priceMinor: number, currency = 'TRY', locale = formatLocale()) {
  try {
    const formatter = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      currencyDisplay: currencyDisplay(currency),
    });
    const fractionDigits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
    return formatter.format(priceMinor / (10 ** fractionDigits));
  } catch {
    return `${currency} ${(priceMinor / 100).toFixed(2)}`;
  }
}

/** Decimal-string minor units never pass through floating-point arithmetic. */
export function formatMinorCurrencyExact(minor: string, currency = 'TRY', locale = formatLocale()) {
  if (!/^\d+$/.test(minor)) throw new Error('Use a nonnegative decimal minor-unit string.');
  const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: currencyDisplay(currency) });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  const padded = minor.padStart(digits + 1, '0');
  const whole = BigInt(digits ? padded.slice(0, -digits) : padded);
  const fraction = digits ? padded.slice(-digits) : '';
  const digitFormatter = new Intl.NumberFormat(locale, { useGrouping: false });
  const digitMap = Array.from({ length: 10 }, (_, i) => digitFormatter.format(i));
  return formatter.formatToParts(whole).map(part => part.type === 'fraction'
    ? [...fraction].map(digit => digitMap[digit.charCodeAt(0) - 48]).join('') : part.value).join('');
}

export function formatServicePrice(priceMinor: number | string, currency: string) {
  return typeof priceMinor === 'string' ? formatMinorCurrencyExact(priceMinor, currency) : formatMinorCurrency(priceMinor, currency);
}
