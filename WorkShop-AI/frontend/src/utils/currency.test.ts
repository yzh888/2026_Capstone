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

it('keeps exact minor strings beyond Number precision and currency fraction digits', () => {
  expect(formatMinorCurrencyExact('900719925474099301','TRY','tr-TR')).toBe('₺9.007.199.254.740.993,01');
  expect(formatMinorCurrencyExact('0001250', 'USD', 'en-US')).toBe('$12.50');
  expect(formatMinorCurrencyExact('123', 'JPY', 'en-US')).toBe('¥123');
  expect(formatMinorCurrencyExact('1234', 'KWD', 'en-US')).toContain('1.234');
  expect(() => formatMinorCurrencyExact('1.2')).toThrow();
});
