import { assistantSchedule } from './assistantSchedule';
import i18n, { formatLocale } from '../i18n';

// Quote preferences use the project's Sydney business zone, never the device zone.
export const QUOTE_TIMEZONE = 'Australia/Sydney';
export const TIME_WINDOWS = [
  { value: '09:00', end: '12:00', label: '09:00–12:00' },
  { value: '12:00', end: '15:00', label: '12:00–15:00' },
  { value: '15:00', end: '18:00', label: '15:00–18:00' },
  { value: '18:00', end: '21:00', label: '18:00–21:00' },
] as const;
export const WINDOW_HINT = 'Choose a preferred 3-hour window. Your provider will confirm the final schedule.';

export function businessDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: QUOTE_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (key: string) => parts.find(p => p.type === key)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export function validDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const value = new Date(`${date}T12:00:00Z`);
  return Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === date;
}
export function preferredInterval(date: string, window: string) {
  const option = TIME_WINDOWS.find(item => item.value === window);
  if (!validDate(date) || !option) return null;
  try {
    const result = assistantSchedule(date, option.value, option.end, QUOTE_TIMEZONE);
    if (!result?.starts_at || !result.ends_at) return null;
    return { preferredStartAt: new Date(result.starts_at).toISOString(), preferredEndAt: new Date(result.ends_at).toISOString() };
  } catch { return null; }
}
export function windowAvailable(date: string, window: string, now = Date.now()) {
  const interval = preferredInterval(date, window);
  return Boolean(interval && Date.parse(interval.preferredStartAt) > now);
}
// Returns translation keys so the message is translated when it is shown.
export function preferenceErrors(date: string, window: string, now = Date.now()) {
  const errors: { preferredDate?: string; preferredWindow?: string } = {};
  if (!date) errors.preferredDate = 'serviceDetail.validation.dateRequired';
  else if (!validDate(date)) errors.preferredDate = 'serviceDetail.validation.dateInvalid';
  else if (date < businessDate(new Date(now))) errors.preferredDate = 'serviceDetail.validation.datePast';
  if (!window) errors.preferredWindow = 'serviceDetail.validation.windowRequired';
  else if (!windowAvailable(date, window, now)) errors.preferredWindow = 'serviceDetail.validation.windowInvalid';
  return errors;
}
export function formatPreference(date: string, window: string) {
  const interval = preferredInterval(date, window);
  if (!interval) return i18n.t('serviceDetail.review.choosePreference');
  const day = new Intl.DateTimeFormat(formatLocale(), { timeZone: QUOTE_TIMEZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(interval.preferredStartAt));
  return `${day}, ${TIME_WINDOWS.find(item => item.value === window)!.label} (${QUOTE_TIMEZONE})`;
}
export function serviceTitleError(title: string) {
  if (typeof title !== 'string') return 'serviceDetail.validation.serviceNameMissing';
  const value = title.trim();
  return !value ? 'serviceDetail.validation.serviceNameMissing' : value.length > 4000 ? 'serviceDetail.validation.serviceNameTooLong' : undefined;
}
