import { describe, expect, it } from 'vitest';
import { formatMinorCurrency } from './currency';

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
