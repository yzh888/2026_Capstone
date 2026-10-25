import type { Service } from '../types/marketplace';
import type { CreateServiceRequestPayload, ServiceRequestUrgency } from '../types/serviceRequests';
import { TranslatableError } from './errors';
import { preferenceErrors, preferredInterval, serviceTitleError } from './quotePreference';
export interface RequestDraft {
  serviceId: string;
  providerId: string;
  locationId: string;
  preferredDate: string;
  preferredWindow: string;
  urgency: ServiceRequestUrgency;
}
export function initialDraft(service: Service): RequestDraft {
  return { serviceId: service.id, providerId: service.providerId, locationId: '', preferredDate: '', preferredWindow: '', urgency: 'normal' };
}
// Each error is a translation key; the sheet translates it when it is shown.
export function validateQuoteRequestDraft(service: Service, providerId: string, draft: RequestDraft, locationIds: string[]) {
  const errors: Partial<Record<keyof RequestDraft | 'service' | 'submit', string>> = { ...preferenceErrors(draft.preferredDate, draft.preferredWindow) };
  if (draft.serviceId !== service.id || draft.providerId !== providerId || service.providerId !== providerId || !service.id || !providerId) errors.service = 'requests.createSheet.validation.serviceChanged';
  errors.service = errors.service || serviceTitleError(service.title);
  if (!errors.service) delete errors.service;
  if (!locationIds.includes(draft.locationId)) errors.locationId = 'requests.createSheet.validation.locationInvalid';
  return errors;
}
export function buildServiceRequestPayload(service: Service, providerId: string, draft: RequestDraft, locationIds: string[]): CreateServiceRequestPayload {
  const errors = validateQuoteRequestDraft(service, providerId, draft, locationIds);
  if (Object.keys(errors).length) throw new TranslatableError(Object.values(errors)[0]!);
  return { rawQuery: service.title.trim(), description: null, categoryId: service.categoryId,
    locationId: draft.locationId, providerId, serviceId: service.id, budgetMinMinor: null, budgetMaxMinor: null,
    currency: service.currency, ...preferredInterval(draft.preferredDate, draft.preferredWindow)!, urgency: draft.urgency, status: 'open' };
}
