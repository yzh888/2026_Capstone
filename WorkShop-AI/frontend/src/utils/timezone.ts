import { formatLocale } from "../i18n";
import type { Availability } from "../types/api";

export const FALLBACK_PROVIDER_TIMEZONE = "Australia/Sydney";

const preferredTimezones = [
  "Australia/Sydney",
  "Australia/Melbourne",
  "Australia/Brisbane",
  "Australia/Adelaide",
  "Australia/Perth",
  "Australia/Darwin",
  "Australia/Hobart",
  "Europe/Istanbul",
];

type IntlWithSupportedValues = typeof Intl & {
  supportedValuesOf?: (key: "timeZone") => string[];
};

const runtimeTimezones =
  (Intl as IntlWithSupportedValues).supportedValuesOf?.("timeZone") ?? [];

export const providerTimezoneOptions = Array.from(
  new Set([...preferredTimezones, ...runtimeTimezones]),
).sort((left, right) => {
  const leftPreferred = preferredTimezones.indexOf(left);
  const rightPreferred = preferredTimezones.indexOf(right);
  if (leftPreferred !== -1 || rightPreferred !== -1) {
    if (leftPreferred === -1) return 1;
    if (rightPreferred === -1) return -1;
    return leftPreferred - rightPreferred;
  }
  return left.localeCompare(right);
});

export function deviceTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK_PROVIDER_TIMEZONE;
  } catch {
    return FALLBACK_PROVIDER_TIMEZONE;
  }
}

export function availabilityTimezone(items: Availability[]) {
  return items[0]?.timezone || deviceTimezone();
}

function numericParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value || 0);
  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour"),
    minute: value("minute"),
    second: value("second"),
  };
}

// Converts a provider-local wall-clock date/time into an instant. Repeating
// the correction accounts for the zone's UTC offset and daylight-saving rule.
export function zonedDateTime(dateKey: string, time: string, timeZone: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hour, minute, second = 0] = time.split(":").map(Number);
  const intended = Date.UTC(year, month - 1, day, hour, minute, second);
  let timestamp = intended;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const actual = numericParts(new Date(timestamp), timeZone);
    const represented = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
    );
    const correction = intended - represented;
    timestamp += correction;
    if (correction === 0) break;
  }
  return new Date(timestamp);
}

export function formatTimeRangeInZone(
  dateKey: string,
  startTime: string,
  endTime: string,
  sourceTimeZone: string,
  displayTimeZone: string,
) {
  const formatter = new Intl.DateTimeFormat(formatLocale(), {
    timeZone: displayTimeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  const start = zonedDateTime(dateKey, startTime, sourceTimeZone);
  const end = zonedDateTime(dateKey, endTime, sourceTimeZone);
  return `${formatter.format(start)} – ${formatter.format(end)}`;
}

// Weekday name in the current language. dayOfWeek follows Date#getDay (0 = Sunday);
// 4 January 2026 was a Sunday, so it is used as the reference week.
export function weekdayName(dayOfWeek: number, style: "long" | "short") {
  return new Intl.DateTimeFormat(formatLocale(), { weekday: style }).format(
    new Date(2026, 0, 4 + dayOfWeek, 12),
  );
}
