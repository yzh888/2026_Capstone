export function formatMinorCurrency(priceMinor: number, currency = 'TRY', locale = 'tr-TR') {
  try {
    const formatter = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      currencyDisplay: 'symbol',
    });
    const fractionDigits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
    return formatter.format(priceMinor / (10 ** fractionDigits));
  } catch {
    return `${currency} ${(priceMinor / 100).toFixed(2)}`;
  }
}

/** Format decimal-string minor units without floating-point conversion. */
export function formatMinorCurrencyExact(minor: string, currency = 'TRY', locale = 'tr-TR') {
  if (!/^\d+$/.test(minor)) throw new Error('Use a nonnegative decimal minor-unit string.');
  const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'symbol' });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  const padded = minor.padStart(digits + 1, '0');
  const whole = BigInt(digits ? padded.slice(0, -digits) : padded);
  const fraction = digits ? padded.slice(-digits) : '';
  const digitFormatter = new Intl.NumberFormat(locale, { useGrouping: false });
  const digitMap = Array.from({ length: 10 }, (_, i) => digitFormatter.format(i));
  return formatter.formatToParts(whole).map(part => part.type === 'fraction'
    ? [...fraction].map(digit => digitMap[digit.charCodeAt(0) - 48]).join('') : part.value).join('');
}
