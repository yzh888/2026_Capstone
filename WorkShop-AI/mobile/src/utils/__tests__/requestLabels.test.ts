import i18n from '../../i18n';
import {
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
