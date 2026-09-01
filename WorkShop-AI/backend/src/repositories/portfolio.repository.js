const { getPool } = require('../config/database');

function queryable(client) {
  return client || getPool();
}

function mapPortfolioItem(row) {
  if (!row) return null;
  return {
    id: row.id,
    providerId: row.provider_id,
    serviceId: row.service_id,
    mediaType: row.media_type,
    mediaStorageKey: row.media_storage_key,
    thumbnailStorageKey: row.thumbnail_storage_key,
    caption: row.caption,
    sortOrder: row.sort_order,
    isPublic: row.is_public,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const portfolioColumns = `
  id,
  provider_id,
  service_id,
  media_type,
  media_storage_key,
  thumbnail_storage_key,
  caption,
  sort_order,
  is_public,
  original_filename,
  mime_type,
  size_bytes,
  created_at,
  updated_at
`;

async function createPortfolioItem(providerId, item, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO provider_portfolio_items
        (provider_id, service_id, media_type, media_storage_key, caption,
         sort_order, original_filename, mime_type, size_bytes)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING ${portfolioColumns}
    `,
    [
      providerId,
      item.serviceId ?? null,
      item.mediaType ?? 'image',
      item.mediaStorageKey,
      item.caption ?? null,
      item.sortOrder ?? 0,
      item.originalFilename ?? null,
      item.mimeType ?? null,
      item.sizeBytes ?? null,
    ],
  );
  return mapPortfolioItem(result.rows[0]);
}

async function findPortfolioItemById(itemId, client) {
  const result = await queryable(client).query(
    `SELECT ${portfolioColumns} FROM provider_portfolio_items WHERE id = $1`,
    [itemId],
  );
  return mapPortfolioItem(result.rows[0]);
}

async function listPortfolioByProvider(providerId, { page, limit, publicOnly }, client) {
  const offset = (page - 1) * limit;
  const conditions = ['provider_id = $1'];
  const values = [providerId];
  if (publicOnly) {
    conditions.push('is_public = TRUE');
  }
  const where = conditions.join(' AND ');

  const db = queryable(client);
  const [items, total] = await Promise.all([
    db.query(
      `
        SELECT ${portfolioColumns}
        FROM provider_portfolio_items
        WHERE ${where}
        ORDER BY sort_order ASC, created_at DESC
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}
      `,
      [...values, limit, offset],
    ),
    db.query(
      `SELECT COUNT(*)::int AS count FROM provider_portfolio_items WHERE ${where}`,
      values,
    ),
  ]);

  return {
    items: items.rows.map(mapPortfolioItem),
    total: total.rows[0].count,
  };
}

async function deletePortfolioItem(itemId, client) {
  const result = await queryable(client).query(
    `DELETE FROM provider_portfolio_items WHERE id = $1 RETURNING ${portfolioColumns}`,
    [itemId],
  );
  return mapPortfolioItem(result.rows[0]);
}

module.exports = {
  createPortfolioItem,
  deletePortfolioItem,
  findPortfolioItemById,
  listPortfolioByProvider,
  mapPortfolioItem,
};
