import i18n from '../../i18n';
import {
  declineNoteText,
  formatBudget,
  providerResponseStatusLabel,
  quoteStatusLabel,
  referenceStatusLabel,
  requestStatusLabel,
  urgencyLabel,
} from '../requestLabels';

afterEach(async () => {
  await i18n.changeLanguage('en');
});

it('shows status labels in English', () => {
  expect(requestStatusLabel('quoted')).toBe('Quoted');
  expect(quoteStatusLabel('accepted')).toBe('Accepted');
  expect(referenceStatusLabel('answered')).toBe('Answered');
  expect(providerResponseStatusLabel('needs_information')).toBe('Information requested');
  expect(urgencyLabel('emergency')).toBe('Emergency');
});

it('shows status labels in Turkish', async () => {
  await i18n.changeLanguage('tr');
  expect(requestStatusLabel('quoted')).toBe('Teklif verildi');
  expect(quoteStatusLabel('accepted')).toBe('Kabul edildi');
  expect(referenceStatusLabel('answered')).toBe('Yanıtlandı');
  expect(providerResponseStatusLabel('needs_information')).toBe('Bilgi istendi');
  expect(urgencyLabel('emergency')).toBe('Acil');
});

it('falls back to the raw API value for an unknown status', async () => {
  await i18n.changeLanguage('tr');
  expect(requestStatusLabel('archived')).toBe('archived');
  expect(quoteStatusLabel('countered')).toBe('countered');
  expect(urgencyLabel('someday')).toBe('someday');
});

it('formats budgets in the current language without changing the amounts', async () => {
  const budget = { budgetMinMinor: 12000, budgetMaxMinor: null, currency: 'AUD' };
  expect(formatBudget(budget)).toBe('From $120.00');
  expect(formatBudget({ ...budget, budgetMinMinor: null })).toBe('Not specified');

  await i18n.changeLanguage('tr');
  expect(formatBudget(budget)).toMatch(/^En az .*120,00/);
  expect(budget.budgetMinMinor).toBe(12000);
});

describe('declineNoteText', () => {
  it('translates an explicit preset code for the reader', async () => {
    const request = { providerResponseReason: 'unavailable_time', providerResponseNote: 'Unavailable at requested time' };
    expect(declineNoteText(request)).toBe('Unavailable at requested time');
    await i18n.changeLanguage('tr');
    expect(declineNoteText(request)).toBe('İstenen zamanda uygun değilim');
  });

  it('keeps Other, missing and unknown codes as the stored note', async () => {
    await i18n.changeLanguage('tr');
    expect(declineNoteText({ providerResponseReason: 'other', providerResponseNote: 'Outside my service area' })).toBe('Outside my service area');
    expect(declineNoteText({ providerResponseReason: null, providerResponseNote: 'Outside my service area' })).toBe('Outside my service area');
    expect(declineNoteText({ providerResponseNote: 'Hizmet bölgemin dışında' })).toBe('Hizmet bölgemin dışında');
    expect(declineNoteText({ providerResponseReason: 'too_busy', providerResponseNote: 'Fully booked' })).toBe('Fully booked');
    expect(declineNoteText({ providerResponseReason: null, providerResponseNote: null })).toBeNull();
  });
});
