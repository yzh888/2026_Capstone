import i18n from '../i18n';
import { formatNumber } from './format';

// Display helpers for ratings. types/ratings.ts stays free of i18n because the Web
// test suite imports it directly.

/** `dimension` is the summary key from `dimensions`, such as 'overall' or 'punctuality'. */
export function ratingDimensionLabel(dimension: string) {
  return i18n.t(`ratings.dimensions.${dimension}`, { defaultValue: dimension });
}

/** Label for a verification or Trust Score status; unknown values show "Unavailable". */
export function ratingStatusLabel(status?: string | null) {
  const unavailable = i18n.t('ratings.status.unavailable');
  if (!status) return unavailable;
  return i18n.t(`ratings.status.${status}`, { defaultValue: unavailable });
}

/** Averages are shown with two decimal places, or a dash when there is no average yet. */
export function formatAverage(value: number | null | undefined) {
  return value == null ? '—' : formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatCount(value: number) {
  return formatNumber(value);
}
