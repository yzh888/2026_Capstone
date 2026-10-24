import { formatLocale } from '../i18n';

// Display formatting in the current app language. Machine calculations that rely on a
// fixed locale (such as en-CA formatToParts for dates) must not use these helpers.

function validDate(value: string | number | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value: string | number | Date, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) {
  const date = validDate(value);
  return date ? new Intl.DateTimeFormat(formatLocale(), options).format(date) : '';
}

export function formatDateTime(value: string | number | Date, options: Intl.DateTimeFormatOptions = {}) {
  return formatDate(value, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', ...options });
}

export function formatTime(value: string | number | Date, options: Intl.DateTimeFormatOptions = {}) {
  return formatDate(value, { hour: 'numeric', minute: '2-digit', ...options });
}

export function formatNumber(value: number, options: Intl.NumberFormatOptions = {}) {
  return new Intl.NumberFormat(formatLocale(), options).format(value);
}

/** Formats integer minor units (such as cents or kuruş) for display; the stored amount is never changed. */
export function formatMoney(amountMinor: number, currency: string) {
  try {
    const formatter = new Intl.NumberFormat(formatLocale(), { style: 'currency', currency });
    const fractionDigits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
    return formatter.format(amountMinor / 10 ** fractionDigits);
  } catch {
    return `${currency} ${(amountMinor / 100).toFixed(2)}`;
  }
}

export function formatDistanceKm(distanceKm: number) {
  // "km" is the same in English and Turkish; the number follows the language.
  return `${formatNumber(distanceKm, { maximumFractionDigits: 1 })} km`;
}
