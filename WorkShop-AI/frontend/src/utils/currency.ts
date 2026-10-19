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

/** Integer minor units (including strings beyond Number.MAX_SAFE_INTEGER) never pass through floating-point arithmetic. */
export function formatMinorCurrencyExact(minor: number | string, currency = 'TRY', locale = formatLocale()) {
  if (typeof minor === 'string' ? !/^-?\d+$/.test(minor) : !Number.isSafeInteger(minor)) throw new Error('Use an integer minor-unit amount.');
  const amount = BigInt(minor);
  const negative = amount < 0n;
  const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: currencyDisplay(currency) });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  const absolute = negative ? -amount : amount;
  const scale = 10n ** BigInt(digits);
  const whole = absolute / scale;
  const fraction = digits ? String(absolute % scale).padStart(digits, '0') : '';
  const digitFormatter = new Intl.NumberFormat(locale, { useGrouping: false });
  const digitMap = Array.from({ length: 10 }, (_, i) => digitFormatter.format(i));
  const signedWhole = negative ? (whole === 0n ? -0 : -whole) : whole;
  return formatter.formatToParts(signedWhole).map(part => part.type === 'fraction'
    ? [...fraction].map(digit => digitMap[digit.charCodeAt(0) - 48]).join('') : part.value).join('');
}

export function formatServicePrice(priceMinor: number | string, currency: string) {
  return typeof priceMinor === 'string' ? formatMinorCurrencyExact(priceMinor, currency) : formatMinorCurrency(priceMinor, currency);
}
