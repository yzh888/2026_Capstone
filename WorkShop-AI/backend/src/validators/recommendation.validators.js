const { z } = require('zod');

const categorySlugs = [
  'plumbing',
  'electrician',
  'cleaning',
  'locksmith',
  'air-conditioner-maintenance',
  'home-appliance-repair',
];

const dateSchema = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}$/,
    'Use YYYY-MM-DD.',
  );

const preferredTimeSchema = z
  .string()
  .regex(
    /^([01]\d|2[0-3]):[0-5]\d(?:-([01]\d|2[0-3]):[0-5]\d)?$/,
    'Use HH:MM or HH:MM-HH:MM.',
  );

const optionalMoneySchema = z
  .number()
  .int()
  .min(0)
  .max(Number.MAX_SAFE_INTEGER)
  .optional()
  .nullable();

const recommendationBodySchema = z
  .object({
    text: z.string().trim().min(1).max(500),

    categorySlug: z
      .enum(categorySlugs)
      .optional(),

    latitude: z
      .number()
      .min(-90)
      .max(90),

    longitude: z
      .number()
      .min(-180)
      .max(180),

    radiusKm: z
      .number()
      .positive()
      .max(10_000)
      .optional(),

    budgetMinMinor: optionalMoneySchema,
    budgetMaxMinor: optionalMoneySchema,

    preferredDate: dateSchema.optional().nullable(),
    preferredTime: preferredTimeSchema.optional().nullable(),

    urgency: z
      .enum(['low', 'normal', 'high'])
      .default('normal'),

    k: z
      .number()
      .int()
      .min(1)
      .max(40)
      .default(40),

    requireAvailability: z
      .boolean()
      .default(true),
  })
  .strict()
  .refine(
    (body) => (
      body.budgetMinMinor === undefined ||
      body.budgetMinMinor === null ||
      body.budgetMaxMinor === undefined ||
      body.budgetMaxMinor === null ||
      body.budgetMinMinor <= body.budgetMaxMinor
    ),
    {
      message:
        'budgetMinMinor must not exceed budgetMaxMinor.',
      path: ['budgetMaxMinor'],
    },
  );

module.exports = {
  recommendationBodySchema,
};