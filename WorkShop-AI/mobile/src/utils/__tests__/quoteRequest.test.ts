import i18n from '../../i18n';
import { messageForError, TranslatableError } from '../errors';
import { buildServiceRequestPayload, initialDraft, validateQuoteRequestDraft } from '../quoteRequest';
import type { Service } from '../../types/marketplace';

const service = {
  id: 'service-1',
  providerId: 'provider-1',
  categoryId: 'category-1',
  title: 'Fix a leaking tap',
  currency: 'AUD',
} as Service;

afterEach(async () => {
  await i18n.changeLanguage('en');
});

it('keeps validation errors as keys so they can follow the language', async () => {
  const errors = validateQuoteRequestDraft(service, 'provider-1', initialDraft(service), ['location-1']);
  expect(errors.locationId).toBe('requests.createSheet.validation.locationInvalid');
  await i18n.changeLanguage('tr');
  expect(i18n.t(errors.locationId!)).toBe('Geçerli bir hizmet konumu seçin.');
});

it('throws a translatable error for an invalid draft', async () => {
  let thrown: unknown;
  try {
    buildServiceRequestPayload(service, 'provider-1', initialDraft(service), ['location-1']);
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(TranslatableError);
  expect(messageForError(thrown)).toBe('Choose a preferred date.');
  await i18n.changeLanguage('tr');
  expect(messageForError(thrown)).toBe('Tercih ettiğiniz tarihi seçin.');
});

it('builds the same canonical payload in Turkish', async () => {
  await i18n.changeLanguage('tr');
  const draft = { ...initialDraft(service), locationId: 'location-1', preferredDate: '2030-03-04', preferredWindow: '09:00', urgency: 'high' as const };
  const payload = buildServiceRequestPayload(service, 'provider-1', draft, ['location-1']);
  expect(payload).toMatchObject({
    rawQuery: 'Fix a leaking tap',
    urgency: 'high',
    currency: 'AUD',
    budgetMinMinor: null,
    preferredStartAt: '2030-03-03T22:00:00.000Z',
    preferredEndAt: '2030-03-04T01:00:00.000Z',
  });
});
