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

describe('currencies that share a dollar sign', () => {
  it('keeps USD, CAD and AUD distinguishable in English and Turkish', async () => {
    expect(['USD', 'CAD', 'AUD'].map((code) => formatMinorCurrency(150000, code))).toEqual(['US$1,500.00', 'CA$1,500.00', 'A$1,500.00']);
    expect(formatMinorCurrencyExact('150005', 'AUD')).toBe('A$1,500.05');

    await i18n.changeLanguage('tr');
    const turkish = ['USD', 'CAD', 'AUD'].map((code) => formatMinorCurrency(150000, code));
    expect(new Set(turkish).size).toBe(3);
    expect(turkish[1]).toContain('CA$');
    expect(turkish[2]).toContain('AU$');
    expect(formatMinorCurrencyExact('150005', 'CAD')).toBe(turkish[1].replace('1.500,00', '1.500,05'));
  });
});

describe('formatMinorCurrencyExact with large and negative amounts', () => {
  it('preserves large string minor units without rounding', () => {
    expect(formatMinorCurrencyExact('9007199254740993', 'USD', 'en-US')).toBe('$90,071,992,547,409.93');
  });
  it('handles negative sub-unit amounts and currency fraction digits', () => {
    expect(formatMinorCurrencyExact(-1, 'USD', 'en-US')).toBe('-$0.01');
    expect(formatMinorCurrencyExact('123', 'JPY', 'en-US')).toContain('123');
    expect(formatMinorCurrencyExact('1234', 'KWD', 'en-US')).toContain('1.234');
  });
});
