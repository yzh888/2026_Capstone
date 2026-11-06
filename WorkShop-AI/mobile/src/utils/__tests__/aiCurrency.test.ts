import { formatMinorCurrencyExact } from '../aiCurrency';

describe('formatMinorCurrencyExact', () => {
  it('formats recommendation prices without passing a BigInt through Intl', () => {
    expect(formatMinorCurrencyExact('150005', 'USD', 'en-US')).toBe('$1,500.05');
    expect(formatMinorCurrencyExact('9007199254740993', 'USD', 'en-US')).toBe('$90,071,992,547,409.93');
  });

  it('keeps currency fraction rules and negative sub-unit amounts', () => {
    expect(formatMinorCurrencyExact(-1, 'USD', 'en-US')).toBe('-$0.01');
    expect(formatMinorCurrencyExact('123', 'JPY', 'en-US')).toBe('¥123');
    expect(formatMinorCurrencyExact('1234', 'KWD', 'en-US')).toContain('1.234');
  });

  it('rejects non-integer minor-unit values', () => {
    expect(() => formatMinorCurrencyExact('1.2', 'USD', 'en-US')).toThrow('integer minor-unit');
    expect(() => formatMinorCurrencyExact(Number.MAX_SAFE_INTEGER + 1, 'USD', 'en-US')).toThrow('integer minor-unit');
  });
});
