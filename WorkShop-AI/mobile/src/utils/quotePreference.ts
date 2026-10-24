import i18n, { formatLocale } from '../i18n';
import { assistantSchedule } from './assistantSchedule';

// Quote preferences use the project's Sydney business zone, never the device zone.
export const QUOTE_TIMEZONE = 'Australia/Sydney';
export const TIME_WINDOWS = [
  { value: '09:00', end: '12:00', label: '09:00–12:00' },
  { value: '12:00', end: '15:00', label: '12:00–15:00' },
  { value: '15:00', end: '18:00', label: '15:00–18:00' },
  { value: '18:00', end: '21:00', label: '18:00–21:00' },
] as const;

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
// Validation results are translation keys, so a visible message follows a language switch.
const VALIDATION = 'requests.createSheet.validation';
export function preferenceErrors(date: string, window: string, now = Date.now()) {
  const errors: { preferredDate?: string; preferredWindow?: string } = {};
  if (!date) errors.preferredDate = `${VALIDATION}.dateRequired`;
  else if (!validDate(date)) errors.preferredDate = `${VALIDATION}.dateInvalid`;
  else if (date < businessDate(new Date(now))) errors.preferredDate = `${VALIDATION}.datePast`;
  if (!window) errors.preferredWindow = `${VALIDATION}.windowRequired`;
  else if (!windowAvailable(date, window, now)) errors.preferredWindow = `${VALIDATION}.windowInvalid`;
  return errors;
}
/** Display only: the weekday and date follow the app language; the stored values stay unchanged. */
export function formatPreference(date: string, window: string) {
  const interval = preferredInterval(date, window);
  if (!interval) return i18n.t('requests.createSheet.choosePreference');
  const day = new Intl.DateTimeFormat(formatLocale(), { timeZone: QUOTE_TIMEZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(interval.preferredStartAt));
  return `${day}, ${TIME_WINDOWS.find(item => item.value === window)!.label} (${QUOTE_TIMEZONE})`;
}
export function serviceTitleError(title: string) {
  if (typeof title !== 'string') return `${VALIDATION}.serviceNameMissing`;
  const value = title.trim();
  return !value ? `${VALIDATION}.serviceNameMissing` : value.length > 4000 ? `${VALIDATION}.serviceNameTooLong` : undefined;
}
