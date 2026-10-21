const { z } = require('zod');
const {
  dateTimeSchema,
  idParams,
  paginatedQuery,
  uuidSchema,
} = require('./common.validators');

const campaignTitleSchema = z.string().trim().min(1).max(160);
const campaignDescriptionSchema = z.string().trim().min(1).max(5000);

const targetIdsSchema = z.array(uuidSchema).min(1).superRefine((ids, context) => {
  const seen = new Set();
  ids.forEach((id, index) => {
    const normalized = id.toLowerCase();
    if (seen.has(normalized)) {
      context.addIssue({
        code: 'custom',
        path: [index],
        message: 'The same target cannot be selected twice.',
      });
    }
    seen.add(normalized);
  });
});

function isValidCampaignWindow(startsAt, endsAt) {
  return new Date(endsAt).getTime() > new Date(startsAt).getTime();
}

function validateTargetMode(body, context, required) {
  const hasCategories = body.categoryIds !== undefined;
  const hasServices = body.serviceIds !== undefined;
  if ((required && hasCategories === hasServices)
    || (!required && hasCategories && hasServices)) {
    context.addIssue({
      code: 'custom',
      path: ['categoryIds'],
      message: 'Select Categories or Services, but not both.',
    });
  }
}

const createCampaignBodySchema = z.object({
  title: campaignTitleSchema,
  description: campaignDescriptionSchema,
  startsAt: dateTimeSchema,
  endsAt: dateTimeSchema,
  categoryIds: targetIdsSchema.optional(),
  serviceIds: targetIdsSchema.optional(),
}).strict().superRefine((body, context) => {
  validateTargetMode(body, context, true);
  if (!isValidCampaignWindow(body.startsAt, body.endsAt)) {
    context.addIssue({
      code: 'custom',
      path: ['endsAt'],
      message: 'Campaign end time must be later than start time.',
    });
  }
});

const updateCampaignBodySchema = z.object({
  title: campaignTitleSchema.optional(),
  description: campaignDescriptionSchema.optional(),
  startsAt: dateTimeSchema.optional(),
  endsAt: dateTimeSchema.optional(),
  isPublished: z.boolean().optional(),
  categoryIds: targetIdsSchema.optional(),
  serviceIds: targetIdsSchema.optional(),
}).strict().superRefine((body, context) => {
  if (Object.keys(body).length === 0) {
    context.addIssue({ code: 'custom', message: 'Provide at least one Campaign field.' });
  }
  validateTargetMode(body, context, false);
  if (body.startsAt !== undefined && body.endsAt !== undefined
    && !isValidCampaignWindow(body.startsAt, body.endsAt)) {
    context.addIssue({
      code: 'custom',
      path: ['endsAt'],
      message: 'Campaign end time must be later than start time.',
    });
  }
});

const adminCampaignListQuerySchema = paginatedQuery();
const campaignListQuerySchema = paginatedQuery();
const campaignServicesQuerySchema = paginatedQuery({ categoryId: uuidSchema.optional() });
const campaignParamsSchema = idParams('campaignId');

module.exports = {
  adminCampaignListQuerySchema,
  campaignListQuerySchema,
  campaignParamsSchema,
  campaignServicesQuerySchema,
  createCampaignBodySchema,
  isValidCampaignWindow,
  updateCampaignBodySchema,
};
