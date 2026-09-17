const attachmentService = require('../services/request-attachment.service');
const { sendPrivateFile } = require('../services/file.service');

// The stored key never leaves the server. Clients follow downloadPath instead,
// which goes back through the authenticated file route.
function toPublicAttachment(requestId, attachment) {
  return {
    id: attachment.id,
    serviceRequestId: attachment.serviceRequestId,
    originalFilename: attachment.originalFilename,
    mimeType: attachment.mimeType,
    sizeBytes: attachment.sizeBytes,
    createdAt: attachment.createdAt,
    downloadPath: `/api/v1/service-requests/${requestId}/attachments/${attachment.id}/file`,
  };
}

async function createAttachment(request, response) {
  const { requestId } = request.validated.params;
  const attachment = await attachmentService.addAttachment(
    requestId,
    request.auth.userId,
    request.auth.roles,
    request.file,
  );

  response.status(201).json({ attachment: toPublicAttachment(requestId, attachment) });
}

async function listAttachments(request, response) {
  const { requestId } = request.validated.params;
  const attachments = await attachmentService.listAttachments(
    requestId,
    request.auth.userId,
    request.auth.roles,
  );

  response.status(200).json({
    attachments: attachments.map((item) => toPublicAttachment(requestId, item)),
  });
}

async function downloadAttachment(request, response) {
  const { requestId, attachmentId } = request.validated.params;
  const file = await attachmentService.getAttachmentFile(
    requestId,
    attachmentId,
    request.auth.userId,
    request.auth.roles,
  );

  return sendPrivateFile(response, file.storageKey, { downloadName: file.downloadName });
}

async function deleteAttachment(request, response) {
  const { requestId, attachmentId } = request.validated.params;
  await attachmentService.removeAttachment(
    requestId,
    attachmentId,
    request.auth.userId,
    request.auth.roles,
  );

  response.status(204).send();
}

module.exports = { createAttachment, deleteAttachment, downloadAttachment, listAttachments };
