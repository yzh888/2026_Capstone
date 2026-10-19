const { z } = require('zod');
const { uuidSchema } = require('./common.validators');

// Same shape the Expo server SDK accepts in Expo.isExpoPushToken.
const expoPushTokenSchema = z
  .string()
  .trim()
  .max(255)
  .regex(/^Expo(?:nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$/, 'Use an Expo push token such as ExponentPushToken[...].');

const pushDeviceParamsSchema = z.object({ installationId: uuidSchema }).strict();

const registerPushDeviceBodySchema = z
  .object({
    platform: z.enum(['ios', 'android']),
    pushToken: expoPushTokenSchema,
  })
  .strict();

module.exports = { pushDeviceParamsSchema, registerPushDeviceBodySchema };
