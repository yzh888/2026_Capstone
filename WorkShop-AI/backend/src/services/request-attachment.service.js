const fs = require('node:fs/promises');
const { withTransaction } = require('../config/database');
const attachmentRepository = require('../repositories/request-attachment.repository');
const providerRepository = require('../repositories/provider.repository');
const workflowRepository = require('../repositories/workflow.repository');
const { AppError } = require('../utils/app-error');
const { absolutePathFor } = require('../config/storage');
const { discardStoredFile } = require('./file.service');

// MVP limits, not confirmed client requirements.
const MAX_ATTACHMENTS_PER_REQUEST = 10;
// Only before the request has been quoted. The workflow moves a request to
// 'quoted' when the first quote arrives and to 'matched' when the customer
// accepts one, so 'matched' is later than 'quoted', not earlier: including it
// here would have let attachments be edited again after acceptance.
const EDITABLE_STATUSES = ['draft', 'open'];

function requestNotFound() {
  return new AppError(404, 'SERVICE_REQUEST_NOT_FOUND', 'Service request was not found.');
}

function attachmentNotFound() {
  return new AppError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment was not found.');
}

// Attachments are deliberately stricter than the request itself. A pre-targeting
// request has no provider_id, and the Stage 1 rule lets any provider read such a
// request; that must not extend to photos of the customer's home, so only a
// named recipient ever sees attachments.
function providerMayReadAttachments(serviceRequest, providerId) {
  if (!providerId || !serviceRequest.providerId) return false;
  return serviceRequest.providerId === providerId;
}

// Pass a client and lock = true to read the request row FOR UPDATE, so a check
// made here still holds when the caller writes inside the same transaction.
async function loadRequestForReading(requestId, userId, roles, client, lock = false) {
  const serviceRequest = await workflowRepository.findServiceRequestById(requestId, client, lock);
  if (!serviceRequest) throw requestNotFound();

  if (serviceRequest.customerId === userId || roles.includes('admin')) {
    return serviceRequest;
  }

  const provider = roles.includes('provider')
    ? await providerRepository.findProviderByUserId(userId)
    : null;

  if (provider) {
    if (providerMayReadAttachments(serviceRequest, provider.id)) return serviceRequest;
    // 404 rather than 403, matching Stage 1: confirming that another customer's
    // request exists is itself a disclosure.
    throw requestNotFound();
  }

  throw new AppError(403, 'FORBIDDEN', 'You cannot access this service request.');
}

// Writing needs ownership plus an editable status. Read access is never enough:
// the addressed provider and admins may look, but only the owner may change.
function assertOwnerMayWrite(serviceRequest, userId) {
  if (serviceRequest.customerId !== userId) {
    throw new AppError(403, 'FORBIDDEN', 'Only the request owner can change its attachments.');
  }
  if (!EDITABLE_STATUSES.includes(serviceRequest.status)) {
    throw new AppError(
      409,
      'REQUEST_NOT_EDITABLE',
      'Attachments can only be changed while the request is a draft or still open. '
      + 'Once it has been quoted, matched, booked, cancelled or closed they are read-only.',
    );
  }
}

// Writing starts from the same access check as reading, so an unrelated provider
// gets the same 404 whether they try to read or to upload, and a request they may
// not see is never confirmed to exist. Ownership is then required on top.
async function loadRequestForWriting(requestId, userId, roles, client, lock = false) {
  const serviceRequest = await loadRequestForReading(requestId, userId, roles, client, lock);
  assertOwnerMayWrite(serviceRequest, userId);
  return serviceRequest;
}

// Runs before multer writes anything, so an upload that was never going to be
// accepted does not touch the disk at all. The same conditions are checked again
// under a row lock once the file has landed, because status and count can change
// in between.
async function assertUploadAllowed(requestId, userId, roles) {
  await loadRequestForWriting(requestId, userId, roles);

  const count = await attachmentRepository.countAttachments(requestId);
  if (count >= MAX_ATTACHMENTS_PER_REQUEST) {
    throw new AppError(
      409,
      'TOO_MANY_ATTACHMENTS',
      `A service request may hold at most ${MAX_ATTACHMENTS_PER_REQUEST} attachments.`,
    );
  }
}

// The client controls both the filename and the declared Content-Type, so the
// first bytes of the stored file must agree with the type multer accepted.
const SIGNATURES = {
  'image/jpeg': (head) => head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff,
  'image/png': (head) => head
    .subarray(0, 8)
    .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (head) => head.subarray(0, 4).toString('ascii') === 'RIFF'
    && head.subarray(8, 12).toString('ascii') === 'WEBP',
  'video/mp4': (head) => head.subarray(4, 8).toString('ascii') === 'ftyp',
};

async function assertFileSignature(file) {
  const handle = await fs.open(absolutePathFor(file.storageKey), 'r');
  let head;
  try {
    const buffer = Buffer.alloc(16);
    const { bytesRead } = await handle.read(buffer, 0, 16, 0);
    head = buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }

  const matches = SIGNATURES[file.mimetype];
  if (!matches || head.length < 12 || !matches(head)) {
    throw new AppError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'File contents do not match the declared file type.',
    );
  }
}

async function addAttachment(requestId, userId, roles, file) {
  if (!file) {
    throw new AppError(400, 'FILE_REQUIRED', 'An attachment must be uploaded in the "file" field.');
  }

  await assertFileSignature(file);

  return withTransaction(async (client) => {
    // Locking the request row serialises concurrent uploads for it, so the
    // count below cannot be overtaken between the check and the insert.
    await loadRequestForWriting(requestId, userId, roles, client, true);

    const count = await attachmentRepository.countAttachments(requestId, client);
    if (count >= MAX_ATTACHMENTS_PER_REQUEST) {
      throw new AppError(
        409,
        'TOO_MANY_ATTACHMENTS',
        `A service request may hold at most ${MAX_ATTACHMENTS_PER_REQUEST} attachments.`,
      );
    }

    return attachmentRepository.createAttachment({
      serviceRequestId: requestId,
      uploadedBy: userId,
      storageKey: file.storageKey,
      originalFilename: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
    }, client);
  });
}

async function listAttachments(requestId, userId, roles) {
  await loadRequestForReading(requestId, userId, roles);
  return attachmentRepository.listAttachments(requestId);
}

async function getAttachmentFile(requestId, attachmentId, userId, roles) {
  await loadRequestForReading(requestId, userId, roles);

  const attachment = await attachmentRepository.findAttachment(requestId, attachmentId);
  if (!attachment) throw attachmentNotFound();

  return { downloadName: attachment.originalFilename, storageKey: attachment.storageKey };
}

async function removeAttachment(requestId, attachmentId, userId, roles) {
  // The editability check and the delete share one request lock, so a request
  // that becomes read-only midway cannot still lose an attachment.
  const deleted = await withTransaction(async (client) => {
    await loadRequestForWriting(requestId, userId, roles, client, true);

    const attachment = await attachmentRepository.deleteAttachment(requestId, attachmentId, client);
    if (!attachment) throw attachmentNotFound();
    return attachment;
  });

  // Only once the transaction has committed. A rolled back delete must leave
  // the file in place, and only this attachment's own key is ever removed.
  await discardStoredFile(deleted.storageKey);
}

module.exports = {
  EDITABLE_STATUSES,
  MAX_ATTACHMENTS_PER_REQUEST,
  addAttachment,
  assertUploadAllowed,
  getAttachmentFile,
  listAttachments,
  removeAttachment,
};
