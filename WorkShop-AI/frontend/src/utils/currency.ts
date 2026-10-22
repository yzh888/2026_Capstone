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

export function formatMinorCurrencyExact(priceMinor: number | string, currency = 'TRY', locale = 'tr-TR') {
  const numeric = typeof priceMinor === 'string' ? Number(priceMinor) : priceMinor;
  if (!Number.isFinite(numeric)) return `${currency} ${priceMinor}`;
  return formatMinorCurrency(numeric, currency, locale);
}
