const { getPool } = require('../config/database');

function queryable(client) {
  return client || getPool();
}

function mapFeedback(row) {
  if (!row) return null;

  return {
    id: row.id,
    type: row.type,
    subject: row.subject,
    description: row.description,
    status: row.status,
    adminResponse: row.admin_response,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAdminFeedback(row) {
  const feedback = mapFeedback(row);
  if (!feedback) return null;

  return {
    ...feedback,
    userId: row.user_id,
    handledBy: row.handled_by,
  };
}

async function createFeedback(userId, { type, subject, description }, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO feedback (user_id, type, subject, description)
      VALUES ($1, $2, $3, $4)
      RETURNING *
    `,
    [userId, type, subject, description],
  );

  return mapFeedback(result.rows[0]);
}

async function listFeedback(whereClause, filters, { page, limit }, mapRow, client) {
  const database = queryable(client);
  const countResult = await database.query(
    `SELECT COUNT(*)::INTEGER AS total FROM feedback ${whereClause}`,
    filters,
  );

  const result = await database.query(
    `
      SELECT *
      FROM feedback
      ${whereClause}
      ORDER BY created_at DESC, id DESC
      LIMIT $${filters.length + 1}
      OFFSET $${filters.length + 2}
    `,
    [...filters, limit, (page - 1) * limit],
  );

  return {
    items: result.rows.map(mapRow),
    total: countResult.rows[0].total,
  };
}

async function listFeedbackForUser(userId, query, client) {
  return listFeedback('WHERE user_id = $1', [userId], query, mapFeedback, client);
}

async function listAdminFeedback({ status, type, page, limit }, client) {
  const conditions = [];
  const filters = [];

  if (status) {
    filters.push(status);
    conditions.push(`status = $${filters.length}`);
  }

  if (type) {
    filters.push(type);
    conditions.push(`type = $${filters.length}`);
  }

  const whereClause = conditions.length
    ? `WHERE ${conditions.join(' AND ')}`
    : '';

  return listFeedback(
    whereClause,
    filters,
    { page, limit },
    mapAdminFeedback,
    client,
  );
}

async function findFeedbackByIdForUpdate(id, client) {
  const result = await queryable(client).query(
    'SELECT * FROM feedback WHERE id = $1 FOR UPDATE',
    [id],
  );

  return mapAdminFeedback(result.rows[0]);
}

async function updateFeedbackByAdmin(
  id,
  expectedStatus,
  { status, adminResponse, adminUserId },
  client,
) {
  const result = await queryable(client).query(
    `
      UPDATE feedback
      SET status = $3,
          admin_response = COALESCE($4, admin_response),
          handled_by = $5
      WHERE id = $1 AND status = $2
      RETURNING *
    `,
    [id, expectedStatus, status, adminResponse ?? null, adminUserId],
  );

  return mapAdminFeedback(result.rows[0]);
}

module.exports = {
  createFeedback,
  findFeedbackByIdForUpdate,
  listAdminFeedback,
  listFeedbackForUser,
  updateFeedbackByAdmin,
};
