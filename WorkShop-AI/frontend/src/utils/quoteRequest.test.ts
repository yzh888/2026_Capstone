import { afterEach, describe, expect, it } from 'vitest';
import type { SearchResult } from '../types/api';
import type { BookingRequestDraft } from '../components/booking/BookingRequestForm';
import i18n from '../i18n';
import { messageForError } from './errors';
import { buildServiceRequestPayload } from './quoteRequest';

const service: SearchResult = {
  serviceId: '11111111-1111-4111-8111-111111111111',
  providerId: '22222222-2222-4222-8222-222222222222',
  categoryId: '33333333-3333-4333-8333-333333333333',
  title: 'Leaking Tap Repair',
  description: 'Repair a leaking tap.',
  priceMinor: 9900,
  currency: 'AUD',
  categoryName: 'Plumbing',
  businessName: 'Test Company',
  ratingAverage: 0,
  ratingCount: 0,
  verificationStatus: 'verified',
  distanceKm: null,
  createdAt: '2026-09-25T00:00:00.000Z',
};

const draft: BookingRequestDraft = {
  serviceId: service.serviceId,
  providerId: service.providerId,
  preferredDate: '2030-09-29',
  preferredWindow: '12:00',
  locationId: '44444444-4444-4444-8444-444444444444',
  urgency: 'normal',
};

describe('buildServiceRequestPayload', () => {
  it('includes the provider and service selected in the search result', () => {
    const payload = buildServiceRequestPayload(service, draft);

    expect(payload).toMatchObject({
      providerId: service.providerId,
      serviceId: service.serviceId,
      categoryId: service.categoryId,
      locationId: draft.locationId,
    });
  });

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('reports a payload problem in the language shown when the error is displayed', async () => {
    let caught: unknown;
    try {
      buildServiceRequestPayload(service, { ...draft, preferredWindow: '' });
    } catch (error) {
      caught = error;
    }
    expect(messageForError(caught)).toBe('Choose a preferred time window.');
    await i18n.changeLanguage('tr');
    expect(messageForError(caught)).toBe('Tercih ettiğiniz zaman aralığını seçin.');
  });
});
