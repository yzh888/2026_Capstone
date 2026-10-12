import { afterEach, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { formatMinorCurrency, formatMinorCurrencyExact } from './currency';

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('formatMinorCurrency', () => {
  it('uses Turkish lira with English number formatting by default', () => {
    expect(formatMinorCurrency(150000)).toBe('₺1,500.00');
  });

  it('follows Turkish number formatting when Turkish is selected', async () => {
    await i18n.changeLanguage('tr');
    const formatted = formatMinorCurrency(150000);
    expect(formatted).toContain('₺');
    expect(formatted).toContain('1.500,00');
  });

  it('keeps the currency supplied by the backend', () => {
    expect(formatMinorCurrency(1250, 'EUR')).toContain('€');
  });
});

describe('formatMinorCurrencyExact', () => {
  it('formats a decimal minor-unit string in the selected language', async () => {
    expect(formatMinorCurrencyExact('150005')).toBe('₺1,500.05');
    await i18n.changeLanguage('tr');
    expect(formatMinorCurrencyExact('150005')).toContain('1.500,05');
  });
});
