import type { CreateServiceRequestPayload } from '../types/api';
import type { ServicePresentation } from '../types/servicePresentation';
import type { BookingRequestDraft } from '../components/booking/BookingRequestForm';
import { TranslatableError } from './errors';

export function currencyFractionDigits(currency: string) {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency })
      .resolvedOptions().maximumFractionDigits;
  } catch {
    return 2;
  }
}

export function majorToMinorUnits(value: string, fractionDigits = 2): number | null {
  const trimmed = value.trim();
  if (!trimmed || !Number.isInteger(fractionDigits) || fractionDigits < 0) return null;

  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match || (match[2]?.length ?? 0) > fractionDigits) return null;

  const scale = 10 ** fractionDigits;
  const whole = Number(match[1]);
  const fractional = Number((match[2] ?? '').padEnd(fractionDigits, '0') || '0');
  const result = whole * scale + fractional;

  return Number.isSafeInteger(result) ? result : null;
}

export function localDateTimeToIso(date: string, time: string): string | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time);
  if (!dateMatch || !timeMatch) return null;

  const [, yearText, monthText, dayText] = dateMatch;
  const [, hourText, minuteText] = timeMatch;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const value = new Date(year, month - 1, day, hour, minute, 0, 0);

  if (
    value.getFullYear() !== year ||
    value.getMonth() !== month - 1 ||
    value.getDate() !== day ||
    value.getHours() !== hour ||
    value.getMinutes() !== minute
  ) return null;

  return value.toISOString();
}

export function buildServiceRequestPayload(
  service: ServicePresentation,
  draft: BookingRequestDraft,
): CreateServiceRequestPayload {
  const fractionDigits = currencyFractionDigits(service.currency);
  const preferredStartAt = localDateTimeToIso(draft.preferredDate, draft.preferredStartTime);
  const preferredEndAt = localDateTimeToIso(draft.preferredDate, draft.preferredEndTime);

  if (!preferredStartAt || !preferredEndAt) {
    throw new TranslatableError('serviceDetail.validation.dateTimeRange');
  }

  const budgetMinMinor = draft.budgetMin
    ? majorToMinorUnits(draft.budgetMin, fractionDigits)
    : null;
  const budgetMaxMinor = draft.budgetMax
    ? majorToMinorUnits(draft.budgetMax, fractionDigits)
    : null;

  if ((draft.budgetMin && budgetMinMinor === null) || (draft.budgetMax && budgetMaxMinor === null)) {
    throw new TranslatableError('serviceDetail.validation.budget');
  }

  return {
    rawQuery: draft.rawQuery.trim(),
    description: draft.description.trim() || null,
    categoryId: service.categoryId,
    locationId: draft.locationId,
    providerId: draft.providerId,
    serviceId: draft.serviceId,
    budgetMinMinor,
    budgetMaxMinor,
    currency: service.currency,
    preferredStartAt,
    preferredEndAt,
    urgency: draft.urgency,
    status: 'open',
  };
}
