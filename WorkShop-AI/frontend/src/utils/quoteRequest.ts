import { preferenceErrors, preferredInterval, serviceTitleError } from './quotePreference';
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

export function buildServiceRequestPayload(
  service: ServicePresentation,
  draft: BookingRequestDraft,
): CreateServiceRequestPayload {
  const titleError = serviceTitleError(service.title);
  if (titleError) throw new TranslatableError(titleError);
  if (service.serviceId !== draft.serviceId || service.providerId !== draft.providerId) throw new TranslatableError('serviceDetail.validation.serviceChanged');
  const errors = preferenceErrors(draft.preferredDate, draft.preferredWindow);
  if (Object.keys(errors).length) throw new TranslatableError(Object.values(errors)[0]);
  const interval = preferredInterval(draft.preferredDate, draft.preferredWindow)!;
  return {
    rawQuery: service.title.trim(), description: null,
    categoryId: service.categoryId, locationId: draft.locationId,
    providerId: service.providerId, serviceId: service.serviceId,
    budgetMinMinor: null, budgetMaxMinor: null, currency: service.currency,
    ...interval, urgency: draft.urgency, status: 'open',
  };
}
