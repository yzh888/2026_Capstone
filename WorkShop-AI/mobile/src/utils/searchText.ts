import i18n, { formatLocale } from '../i18n';
import type { SearchSort, ServerTextCode } from '../types/search';
import { formatDate, formatNumber } from './format';

export type ServerTextGroup = 'guidance' | 'suggestions' | 'recommendation' | 'preview' | 'reasons';

// Category names come from the database in English. The seeded categories have
// translations keyed by slug; any other category keeps its stored name.
export function categoryLabel(name: string, slug?: string | null) {
  const key = slug || name.trim().toLowerCase().replace(/\s+/g, '-');
  return i18n.t(`categories.${key}`, { defaultValue: name });
}

/** Shows a server message in the current language when its code is known, otherwise the server's own text. */
export function serverText(
  group: ServerTextGroup,
  code: string | null | undefined,
  fallback: string,
  values?: Record<string, string>,
) {
  const key = `search.serverText.${group}.${code}`;
  return code && i18n.exists(key) ? i18n.t(key, values ?? {}) : fallback;
}

/** Turns the numbers sent with a ranking reason code into display text for the current language. */
export function reasonValues(params: ServerTextCode['params'] = {}) {
  const values: Record<string, string> = {};
  if (typeof params.distanceKm === 'number') values.distance = formatRating(params.distanceKm);
  if (typeof params.overlapPercent === 'number') {
    values.overlap = formatNumber(params.overlapPercent / 100, { style: 'percent' });
  }
  return values;
}

export function rankingReasonText(reason: string, reasonCode?: ServerTextCode | null) {
  return serverText('reasons', reasonCode?.code, reason, reasonValues(reasonCode?.params));
}

/** Ratings and distances are shown with exactly one decimal place. */
export function formatRating(value: number) {
  return formatNumber(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** Upper-cases display text with the language's own rules (Turkish "i" becomes "İ"). */
export function upperText(text: string) {
  return text.toLocaleUpperCase(formatLocale());
}

/** The first letters of up to two words, used as a small visual mark. */
export function initialsText(value: string) {
  return upperText(
    value
      .split(/[\s-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0])
      .join(''),
  );
}

/** Weekday name for an availability day (0 = Sunday … 6 = Saturday) in the current language. */
export function weekdayName(dayOfWeek: number) {
  // 7 January 2024 was a Sunday, so adding the day number gives a date on that weekday.
  return formatDate(new Date(Date.UTC(2024, 0, 7 + dayOfWeek)), { weekday: 'long', timeZone: 'UTC' });
}

export function verificationLabel(status: string | null | undefined) {
  if (!status) return i18n.t('search.comparison.notProvided');
  if (status === 'verified') return i18n.t('search.common.verified');
  return i18n.t(`search.comparison.verificationStatus.${status}`, { defaultValue: status });
}

// Sort values are sent to the API unchanged; only the label is translated.
export const SORT_OPTIONS: { labelKey: string; value: SearchSort }[] = [
  { labelKey: 'search.results.sortNewest', value: 'newest' },
  { labelKey: 'search.mobile.sortPriceAsc', value: 'price_asc' },
  { labelKey: 'search.mobile.sortPriceDesc', value: 'price_desc' },
  { labelKey: 'search.results.sortRating', value: 'rating_desc' },
  { labelKey: 'search.results.sortDistance', value: 'distance_asc' },
];
