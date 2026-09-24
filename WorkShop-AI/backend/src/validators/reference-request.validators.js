const { z } = require('zod');
const { idParams, paginatedQuery } = require('./common.validators');

const referenceRequestStatuses = [
  'pending',
  'accepted',
  'declined',
  'answered',
];

const serviceRequestReferenceParamsSchema = idParams('requestId');

const createReferenceRequestBodySchema = z
  .object({
    message: z
      .string()
      .trim()
      .min(1, 'Reference request message must not be empty.')
      .max(2000, 'Reference request message must not exceed 2000 characters.')
      .nullable()
      .optional(),
  })
  .strict();

const referenceRequestParamsSchema = idParams();

const referenceRequestListQuerySchema = paginatedQuery({
  scope: z.enum(['sent', 'received']),
  status: z
    .enum(referenceRequestStatuses)
    .optional(),
});

const updateReferenceDecisionBodySchema = z
  .object({
    decision: z.enum(['accepted', 'declined']),
  })
  .strict();

const createReferenceResponseBodySchema = z
  .object({
    responseText: z
      .string()
      .trim()
      .min(1, 'Reference response must not be empty.',)
      .max(5000, 'Reference response must not exceed 5000 characters.'),
  })
  .strict();

module.exports = {
  createReferenceRequestBodySchema,
  createReferenceResponseBodySchema,
  referenceRequestListQuerySchema,
  referenceRequestParamsSchema,
  serviceRequestReferenceParamsSchema,
  updateReferenceDecisionBodySchema,
};