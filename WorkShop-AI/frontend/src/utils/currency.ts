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
