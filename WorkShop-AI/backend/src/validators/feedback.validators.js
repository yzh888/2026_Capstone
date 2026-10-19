const { z } = require('zod');
const { idParams, paginatedQuery } = require('./common.validators');

const feedbackTypeSchema = z.enum(['complaint', 'suggestion', 'other']);
const feedbackStatusSchema = z.enum(['pending', 'in_progress', 'resolved']);

const createFeedbackBodySchema = z
  .object({
    type: feedbackTypeSchema,
    subject: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(5000),
  })
  .strict();

const feedbackListQuerySchema = paginatedQuery();

const adminFeedbackListQuerySchema = paginatedQuery({
  status: feedbackStatusSchema.optional(),
  type: feedbackTypeSchema.optional(),
});

const adminFeedbackParamsSchema = idParams('feedbackId');

const updateAdminFeedbackBodySchema = z
  .object({
    status: z.enum(['in_progress', 'resolved']).optional(),
    adminResponse: z.string().trim().min(1).max(5000).optional(),
  })
  .strict()
  .refine(
    (body) => body.status !== undefined || body.adminResponse !== undefined,
    'Provide a status or administrator response.',
  );

module.exports = {
  adminFeedbackListQuerySchema,
  adminFeedbackParamsSchema,
  createFeedbackBodySchema,
  feedbackListQuerySchema,
  updateAdminFeedbackBodySchema,
};
