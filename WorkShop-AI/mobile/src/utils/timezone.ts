import type { Availability } from '@/src/types/marketplace';

export const FALLBACK_TIMEZONE = 'Australia/Sydney';

export function deviceTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK_TIMEZONE;
  } catch {
    return FALLBACK_TIMEZONE;
  }
}

export function availabilityTimezone(items: Availability[]) {
  return items[0]?.timezone || FALLBACK_TIMEZONE;
}
