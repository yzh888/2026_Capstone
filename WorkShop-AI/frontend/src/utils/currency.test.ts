import { describe, expect, it } from 'vitest';
import { formatMinorCurrency, formatMinorCurrencyExact } from './currency';

describe('formatMinorCurrency', () => {
  it('uses Turkish lira and the Turkish market locale by default', () => {
    const formatted = formatMinorCurrency(150000);
    expect(formatted).toContain('₺');
    expect(formatted).toContain('1.500');
  });

  it('keeps the currency supplied by the backend', () => {
    expect(formatMinorCurrency(1250, 'EUR')).toContain('€');
  });
});

it('keeps exact minor strings beyond Number precision and currency fraction digits', () => {
  expect(formatMinorCurrencyExact('900719925474099301')).toBe('₺9.007.199.254.740.993,01');
  expect(formatMinorCurrencyExact('0001250', 'USD', 'en-US')).toBe('$12.50');
  expect(formatMinorCurrencyExact('123', 'JPY', 'en-US')).toBe('¥123');
  expect(formatMinorCurrencyExact('1234', 'KWD', 'en-US')).toContain('1.234');
  expect(() => formatMinorCurrencyExact('1.2')).toThrow();
});
