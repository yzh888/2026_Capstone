/** Preserve integer minor units, including API strings larger than Number.MAX_SAFE_INTEGER. */
export function formatMinorCurrencyExact(priceMinor: number | string, currency = 'TRY', locale = 'tr-TR') {
  const amount = BigInt(priceMinor);
  const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  const scale = 10n ** BigInt(digits);
  const whole = amount / scale;
  const fraction = (amount < 0n ? -amount : amount) % scale;
  const localizedFraction = new Intl.NumberFormat(locale, { minimumIntegerDigits: Math.max(1, digits), useGrouping: false }).format(fraction);
  return formatter.formatToParts(amount < 0n && whole === 0n ? -0 : whole)
    .map(part => part.type === 'fraction' ? localizedFraction : part.value).join('');
}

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
