const express = require('express');
const attachmentController = require('../controllers/request-attachment.controller');
const attachmentService = require('../services/request-attachment.service');
const { authenticate } = require('../middleware/authenticate');
const { uploadTo } = require('../middleware/upload');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  attachmentItemParamsSchema,
  attachmentRequestParamsSchema,
} = require('../validators/request-attachment.validators');

const requestAttachmentRouter = express.Router({ mergeParams: true });
requestAttachmentRouter.use(authenticate);

// multer writes to disk as soon as it parses the body, so ownership, status and
// the per-request limit are checked here first and re-checked under a row lock
// afterwards. A request that was never going to be accepted never lands a file.
const assertUploadAllowed = asyncHandler(async (request, _response, next) => {
  await attachmentService.assertUploadAllowed(
    request.validated.params.requestId,
    request.auth.userId,
    request.auth.roles,
  );
  next();
});

requestAttachmentRouter.post(
  '/:requestId/attachments',
  validateRequest({ params: attachmentRequestParamsSchema }),
  assertUploadAllowed,
  uploadTo('request-attachment'),
  asyncHandler(attachmentController.createAttachment),
);

requestAttachmentRouter.get(
  '/:requestId/attachments',
  validateRequest({ params: attachmentRequestParamsSchema }),
  asyncHandler(attachmentController.listAttachments),
);

requestAttachmentRouter.get(
  '/:requestId/attachments/:attachmentId/file',
  validateRequest({ params: attachmentItemParamsSchema }),
  asyncHandler(attachmentController.downloadAttachment),
);

requestAttachmentRouter.delete(
  '/:requestId/attachments/:attachmentId',
  validateRequest({ params: attachmentItemParamsSchema }),
  asyncHandler(attachmentController.deleteAttachment),
);

module.exports = { requestAttachmentRouter };
