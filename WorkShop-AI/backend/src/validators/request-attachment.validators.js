const { z } = require('zod');
const { uuidSchema } = require('./common.validators');

const attachmentRequestParamsSchema = z
  .object({ requestId: uuidSchema })
  .strict();

// attachmentId is always checked against requestId in the service, so a valid
// attachment id from another request still fails.
const attachmentItemParamsSchema = z
  .object({ requestId: uuidSchema, attachmentId: uuidSchema })
  .strict();

module.exports = { attachmentItemParamsSchema, attachmentRequestParamsSchema };
