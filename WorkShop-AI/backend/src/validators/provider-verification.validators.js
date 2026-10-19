const { z } = require('zod');
const {
  idParams,
  paginatedQuery,
  uuidSchema,
} = require('./common.validators');

const submissionStatusSchema = z.enum([
  'pending',
  'verified',
  'rejected',
]);

const submissionCredentialSchema = z
  .object({
    credentialId: uuidSchema,
    replacesCredentialId: uuidSchema.optional(),
  })
  .strict()
  .refine(
    (item) =>
      item.replacesCredentialId === undefined
      || item.replacesCredentialId.toLowerCase()
        !== item.credentialId.toLowerCase(),
    {
      path: ['replacesCredentialId'],
      message: 'A credential cannot replace itself.',
    },
  );

const createSubmissionBodySchema = z
  .object({
    credentials: z
      .array(submissionCredentialSchema)
      .max(20, 'Submit no more than 20 credentials at once.'),
  })
  .strict()
  .superRefine((body, context) => {
    const credentialIds = new Set();
    const replacedCredentialIds = new Set();

    body.credentials.forEach((item, index) => {
      const credentialId = item.credentialId.toLowerCase();

      if (credentialIds.has(credentialId)) {
        context.addIssue({
          code: 'custom',
          path: ['credentials', index, 'credentialId'],
          message: 'The same credential cannot be submitted twice.',
        });
      }

      credentialIds.add(credentialId);

      if (item.replacesCredentialId !== undefined) {
        const replacedId = item.replacesCredentialId.toLowerCase();

        if (replacedCredentialIds.has(replacedId)) {
          context.addIssue({
            code: 'custom',
            path: [
              'credentials',
              index,
              'replacesCredentialId',
            ],
            message:
              'An existing credential cannot be replaced twice '
              + 'in one submission.',
          });
        }

        replacedCredentialIds.add(replacedId);
      }
    });
  });

const submissionParamsSchema = idParams('submissionId');

const providerSubmissionListQuerySchema = paginatedQuery({
  status: submissionStatusSchema.optional(),
});

const adminSubmissionListQuerySchema = paginatedQuery({
  status: submissionStatusSchema.optional(),
  providerId: uuidSchema.optional(),
});

const reviewNoteSchema = z
  .string()
  .trim()
  .min(1, 'Review note must not be empty.')
  .max(2000, 'Review note must not exceed 2000 characters.');

const rejectionReasonSchema = z
  .string()
  .trim()
  .min(1, 'Rejection reason is required.')
  .max(2000, 'Rejection reason must not exceed 2000 characters.');

const decideSubmissionBodySchema = z.discriminatedUnion(
  'decision',
  [
    z
      .object({
        decision: z.literal('approve'),
        reviewNote: reviewNoteSchema.optional(),
      })
      .strict(),

    z
      .object({
        decision: z.literal('reject'),
        rejectionReason: rejectionReasonSchema,
        reviewNote: reviewNoteSchema.optional(),
      })
      .strict(),
  ],
);

module.exports = {
  adminSubmissionListQuerySchema,
  createSubmissionBodySchema,
  decideSubmissionBodySchema,
  providerSubmissionListQuerySchema,
  submissionParamsSchema,
};