const { getPool } = require('../config/database');

function queryable(client) {
  return client || getPool();
}

function mapAttachment(row) {
  if (!row) return null;

  return {
    id: row.id,
    serviceRequestId: row.service_request_id,
    uploadedBy: row.uploaded_by,
    storageKey: row.storage_key,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    createdAt: row.created_at,
  };
}

async function createAttachment(attachment, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO service_request_attachments
        (service_request_id, uploaded_by, storage_key, original_filename, mime_type, size_bytes)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `,
    [
      attachment.serviceRequestId,
      attachment.uploadedBy,
      attachment.storageKey,
      attachment.originalFilename,
      attachment.mimeType,
      attachment.sizeBytes,
    ],
  );

  return mapAttachment(result.rows[0]);
}

async function listAttachments(serviceRequestId, client) {
  const result = await queryable(client).query(
    `
      SELECT * FROM service_request_attachments
      WHERE service_request_id = $1
      ORDER BY created_at, id
    `,
    [serviceRequestId],
  );

  return result.rows.map(mapAttachment);
}

async function countAttachments(serviceRequestId, client) {
  const result = await queryable(client).query(
    'SELECT COUNT(*)::int AS count FROM service_request_attachments WHERE service_request_id = $1',
    [serviceRequestId],
  );

  return result.rows[0].count;
}

// Both ids are in the WHERE clause, so an attachment that belongs to a different
// request is simply not found rather than being read and checked afterwards.
async function findAttachment(serviceRequestId, attachmentId, client) {
  const result = await queryable(client).query(
    'SELECT * FROM service_request_attachments WHERE id = $1 AND service_request_id = $2',
    [attachmentId, serviceRequestId],
  );

  return mapAttachment(result.rows[0]);
}

async function deleteAttachment(serviceRequestId, attachmentId, client) {
  const result = await queryable(client).query(
    'DELETE FROM service_request_attachments WHERE id = $1 AND service_request_id = $2 RETURNING *',
    [attachmentId, serviceRequestId],
  );

  return mapAttachment(result.rows[0]);
}

module.exports = {
  countAttachments,
  createAttachment,
  deleteAttachment,
  findAttachment,
  listAttachments,
};
