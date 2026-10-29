const {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  currencyFractionDigits,
  formatMinorAmount,
  isSupportedCurrency,
} = require('../src/utils/currency');
const { supportedCurrencySchema } = require('../src/validators/common.validators');
const {
  createServiceBodySchema,
  updateServiceBodySchema,
} = require('../src/validators/marketplace.validators');

const service = {
  categoryId: '0f8fad5b-d9cb-469f-a165-70867728950e',
  title: 'Leaking pipe repair',
  description: 'Fixes leaking pipes.',
  priceMinor: 12500,
};

describe('supported currencies', () => {
  test('the default currency is supported', () => {
    expect(isSupportedCurrency(DEFAULT_CURRENCY)).toBe(true);
  });

  test('uses ISO 4217 minor units, including zero-decimal currencies', () => {
    expect(currencyFractionDigits('TRY')).toBe(2);
    expect(currencyFractionDigits('AUD')).toBe(2);
    expect(currencyFractionDigits('JPY')).toBe(0);
    expect(currencyFractionDigits('KRW')).toBe(0);
    expect(currencyFractionDigits('XYZ')).toBe(2);
  });

  test('every listed currency matches the Intl minor-unit count', () => {
    for (const [code, digits] of Object.entries(SUPPORTED_CURRENCIES)) {
      const intlDigits = new Intl.NumberFormat('en', { style: 'currency', currency: code })
        .resolvedOptions().maximumFractionDigits;
      expect([code, digits]).toEqual([code, intlDigits]);
    }
  });

  test('formats minor units with the currency exponent', () => {
    expect(formatMinorAmount(15050, 'USD')).toBe('150.50 USD');
    expect(formatMinorAmount(1500, 'JPY')).toBe('1500 JPY');
    expect(formatMinorAmount(900, null)).toBe('9.00 TRY');
  });

  test('isSupportedCurrency only accepts listed upper-case codes', () => {
    expect(isSupportedCurrency('EUR')).toBe(true);
    expect(isSupportedCurrency('eur')).toBe(false);
    expect(isSupportedCurrency('XYZ')).toBe(false);
    expect(isSupportedCurrency('toString')).toBe(false);
    expect(isSupportedCurrency(undefined)).toBe(false);
  });
});

describe('supportedCurrencySchema', () => {
  test('normalises case before checking the list', () => {
    expect(supportedCurrencySchema.parse(' aud ')).toBe('AUD');
  });

  test.each(['XYZ', 'US', 'EURO', ''])('rejects %p', (value) => {
    expect(supportedCurrencySchema.safeParse(value).success).toBe(false);
  });
});

describe('service currency validation', () => {
  test('a new service may omit the currency or use a supported one', () => {
    expect(createServiceBodySchema.safeParse(service).success).toBe(true);
    expect(createServiceBodySchema.parse({ ...service, currency: 'jpy' }).currency).toBe('JPY');
  });

  test('an unsupported currency is rejected on create and update', () => {
    expect(createServiceBodySchema.safeParse({ ...service, currency: 'XYZ' }).success).toBe(false);
    expect(updateServiceBodySchema.safeParse({ currency: 'XYZ' }).success).toBe(false);
    expect(updateServiceBodySchema.parse({ currency: 'gbp' }).currency).toBe('GBP');
  });
});
