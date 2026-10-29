const { z } = require('zod');
const { isSupportedCurrency } = require('../utils/currency');

const uuidSchema = z.string().uuid();
const moneyMinorSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const positiveMoneyMinorSchema = moneyMinorSchema.min(1);
const currencySchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/, 'Use a three-letter currency code.')
  .transform((value) => value.toUpperCase());
// Service prices and price comparisons are limited to the Stripe-supported list in utils/currency.js.
const supportedCurrencySchema = currencySchema.refine(isSupportedCurrency, 'Use a supported currency code.');
const dateTimeSchema = z.string().datetime({ offset: true });
const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use an ISO date such as 2026-08-29.')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
  }, 'Use a real calendar date.');
const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time in HH:mm format.');

const paginationFields = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

function paginatedQuery(fields = {}) {
  return z.object({ ...paginationFields, ...fields }).strict();
}

function idParams(field = 'id') {
  return z.object({ [field]: uuidSchema }).strict();
}

function paginationMeta({ page, limit }, total) {
  return {
    page,
    limit,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

module.exports = {
  currencySchema,
  dateSchema,
  dateTimeSchema,
  idParams,
  moneyMinorSchema,
  paginatedQuery,
  paginationMeta,
  positiveMoneyMinorSchema,
  supportedCurrencySchema,
  timeSchema,
  uuidSchema,
};
