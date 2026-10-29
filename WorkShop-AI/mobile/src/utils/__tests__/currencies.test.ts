import { currencyFractionDigits } from '../../components/provider/quoteValidation';
import {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  currencyForRegion,
  parseSupportedCurrency,
  regionCurrency,
  regionFromLocale,
  regionFromTimeZone,
} from '../currencies';

it('lists only currencies with a known minor unit, including zero-decimal ones', () => {
  expect(SUPPORTED_CURRENCIES).toContain(DEFAULT_CURRENCY);
  expect(currencyFractionDigits('TRY')).toBe(2);
  expect(currencyFractionDigits('JPY')).toBe(0);
  expect(currencyFractionDigits('KRW')).toBe(0);
});

it('normalises and checks currency codes', () => {
  expect(parseSupportedCurrency(' aud ')).toBe('AUD');
  expect(parseSupportedCurrency('XYZ')).toBeNull();
  expect(parseSupportedCurrency(undefined)).toBeNull();
});

it('reads the region from a time zone or a locale tag', () => {
  expect(regionFromTimeZone('Australia/Sydney')).toBe('AU');
  expect(regionFromTimeZone('Europe/Istanbul')).toBe('TR');
  expect(regionFromTimeZone('America/Indiana/Indianapolis')).toBe('US');
  expect(regionFromTimeZone('UTC')).toBeNull();
  expect(regionFromLocale('en-AU')).toBe('AU');
  expect(regionFromLocale('zh-Hans-CN')).toBe('CN');
  expect(regionFromLocale('tr_TR')).toBe('TR');
  expect(regionFromLocale('en')).toBeNull();
  expect(currencyForRegion('de')).toBe('EUR');
  expect(currencyForRegion('BR')).toBeNull();
});

it('prefers where the device is over its language, then falls back to TRY', () => {
  expect(regionCurrency('Australia/Sydney', ['zh-CN'])).toBe('AUD');
  expect(regionCurrency('Europe/Istanbul', ['en-US'])).toBe('TRY');
  expect(regionCurrency('UTC', ['fr-FR'])).toBe('EUR');
  expect(regionCurrency('UTC', ['pt-BR', 'en'])).toBe(DEFAULT_CURRENCY);
  expect(regionCurrency(null, [])).toBe(DEFAULT_CURRENCY);
});
