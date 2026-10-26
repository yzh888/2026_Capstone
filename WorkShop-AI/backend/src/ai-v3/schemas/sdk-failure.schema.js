const { z } = require('zod');
// Internal operational metadata only; never include provider text or payloads.
const sdkFailureSchema = z.object({
  category: z.enum(['timeout', 'connection', 'authentication', 'permission', 'rate_limit', 'invalid_request', 'upstream', 'unknown']),
  http_status: z.number().int().min(400).max(599).nullable(),
  timeout: z.boolean(),
}).strict();
module.exports = { sdkFailureSchema };
