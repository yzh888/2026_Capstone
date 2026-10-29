// Currencies a service can be listed in. Every code here is a Stripe-supported
// presentment currency, and fractionDigits follows ISO 4217 and Stripe's
// minor-unit rules (JPY and KRW are zero-decimal, so 1 minor unit = 1 yen/won).
// Keep this list in sync with frontend/src/utils/currencies.ts and
// mobile/src/utils/currencies.ts.
const SUPPORTED_CURRENCIES = Object.freeze({
  TRY: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  AUD: 2,
  NZD: 2,
  CAD: 2,
  CHF: 2,
  JPY: 0,
  CNY: 2,
  HKD: 2,
  SGD: 2,
  INR: 2,
  KRW: 0,
});

// Used when a caller does not name a currency. Existing listings are in lira.
const DEFAULT_CURRENCY = 'TRY';

function isSupportedCurrency(code) {
  return typeof code === 'string' && Object.hasOwn(SUPPORTED_CURRENCIES, code);
}

// Unknown codes keep the historical two-decimal assumption.
function currencyFractionDigits(code) {
  return isSupportedCurrency(code) ? SUPPORTED_CURRENCIES[code] : 2;
}

// Plain-text amount for server-generated messages, e.g. "150.50 USD" or "1500 JPY".
function formatMinorAmount(minor, currency) {
  const code = currency || DEFAULT_CURRENCY;
  const digits = currencyFractionDigits(code);
  return `${(Number(minor) / 10 ** digits).toFixed(digits)} ${code}`;
}

module.exports = {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  currencyFractionDigits,
  formatMinorAmount,
  isSupportedCurrency,
};
