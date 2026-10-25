import { afterEach, expect, it } from 'vitest';
import i18n from '../i18n';
import { declineNoteText, declinePayload } from './declineReason';

afterEach(async () => {
  await i18n.changeLanguage('en');
});

it('sends a preset as its code with the English wording, whatever the provider language is', async () => {
  await i18n.changeLanguage('tr');
  expect(declinePayload('serviceArea', '')).toEqual({ status: 'declined', reason: 'service_area', note: 'Outside my service area' });
});

it('sends Other with the typed note unchanged, and no note when nothing was typed', () => {
  expect(declinePayload('other', '  Outside my service area ')).toEqual({ status: 'declined', reason: 'other', note: 'Outside my service area' });
  expect(declinePayload('other', '   ')).toEqual({ status: 'declined', reason: 'other' });
  expect(declinePayload('', '')).toEqual({ status: 'declined' });
});

it('translates only an explicit preset code', async () => {
  await i18n.changeLanguage('tr');
  expect(declineNoteText({ providerResponseReason: 'service_area', providerResponseNote: 'Outside my service area' })).toBe('Hizmet bölgemin dışında');
  expect(declineNoteText({ providerResponseReason: 'other', providerResponseNote: 'Outside my service area' })).toBe('Outside my service area');
  expect(declineNoteText({ providerResponseReason: null, providerResponseNote: 'Outside my service area' })).toBe('Outside my service area');
  expect(declineNoteText({ providerResponseNote: 'Hizmet bölgemin dışında' })).toBe('Hizmet bölgemin dışında');
});
