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


describe('formatMinorCurrencyExact', () => {
  it('preserves large string minor units without rounding', () => {
    expect(formatMinorCurrencyExact('9007199254740993', 'USD', 'en-US')).toBe('$90,071,992,547,409.93');
  });
  it('handles negative sub-unit amounts and currency fraction digits', () => {
    expect(formatMinorCurrencyExact(-1, 'USD', 'en-US')).toBe('-$0.01');
    expect(formatMinorCurrencyExact('123', 'JPY', 'en-US')).toContain('123');
    expect(formatMinorCurrencyExact('1234', 'KWD', 'en-US')).toContain('1.234');
  });
});
