const { getPool } = require('../config/database');
const { publicServiceEligibilitySql } = require('./marketplace.repository');

function queryable(client) {
  return client || getPool();
}

function mapAdminCampaign(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    targetType: row.target_type,
    categoryIds: row.category_ids,
    serviceIds: row.service_ids,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    isPublished: row.is_published,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPublicCampaign(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    targetType: row.target_type,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
  };
}

function mapServiceCard(row) {
  return {
    serviceId: row.id,
    title: row.title,
    description: row.description,
    priceMinor: Number(row.price_minor),
    currency: row.currency,
    categoryId: row.category_id,
    categoryName: row.category_name,
    providerId: row.provider_id,
    businessName: row.business_name,
    ratingAverage: Number(row.rating_average),
    ratingCount: row.rating_count,
    verificationStatus: row.verification_status,
    distanceKm: null,
    matchedLocation: null,
    createdAt: row.created_at,
  };
}

const adminCampaignSelect = `
  c.*,
  ARRAY(
    SELECT cc.category_id
    FROM campaign_categories cc
    WHERE cc.campaign_id = c.id
    ORDER BY cc.category_id
  ) AS category_ids,
  ARRAY(
    SELECT cs.service_id
    FROM campaign_services cs
    WHERE cs.campaign_id = c.id
    ORDER BY cs.service_id
  ) AS service_ids
`;

// Drive public queries from a Campaign's targets instead of checking the
// Category ancestry of every Service candidate. UNION deduplicates overlapping
// selected Category branches before they are joined to Services.
const targetedServicesSql = `
  WITH RECURSIVE category_targets(id) AS (
    SELECT cc.category_id
    FROM campaign_categories cc
    WHERE cc.campaign_id = c.id AND c.target_type = 'category'
    UNION
    SELECT child.id
    FROM categories child
    JOIN category_targets parent ON child.parent_id = parent.id
  )
  SELECT s.*
  FROM campaign_services cs
  JOIN services s ON s.id = cs.service_id
  WHERE c.target_type = 'service' AND cs.campaign_id = c.id
  UNION ALL
  SELECT s.*
  FROM category_targets target
  JOIN services s ON s.category_id = target.id
  WHERE c.target_type = 'category'
`;

const publicWindowSql = `
  c.is_published = TRUE
  AND c.starts_at <= CURRENT_TIMESTAMP
  AND CURRENT_TIMESTAMP < c.ends_at
`;

const hasEligibleServiceSql = `
  EXISTS (
    SELECT 1
    FROM LATERAL (${targetedServicesSql}) s
    WHERE ${publicServiceEligibilitySql}
  )
`;

async function listAdminCampaigns({ page, limit }, client) {
  const database = queryable(client);
  const count = await database.query('SELECT COUNT(*)::INTEGER AS total FROM campaigns');
  const result = await database.query(
    `SELECT ${adminCampaignSelect}
     FROM campaigns c
     ORDER BY c.created_at DESC, c.id DESC
     LIMIT $1 OFFSET $2`,
    [limit, (page - 1) * limit],
  );
  return {
    items: result.rows.map(mapAdminCampaign),
    total: count.rows[0].total,
  };
}

async function findCampaignById(id, client) {
  const result = await queryable(client).query(
    `SELECT ${adminCampaignSelect}
     FROM campaigns c
     WHERE c.id = $1`,
    [id],
  );
  return mapAdminCampaign(result.rows[0]);
}

async function lockCampaignById(client, id) {
  const result = await client.query('SELECT id FROM campaigns WHERE id = $1 FOR UPDATE', [id]);
  return result.rowCount > 0;
}

async function targetIdsExist(targetType, targetIds, client) {
  const table = targetType === 'category' ? 'categories' : 'services';
  const result = await queryable(client).query(
    `SELECT COUNT(*)::INTEGER AS total FROM ${table} WHERE id = ANY($1::uuid[])`,
    [targetIds],
  );
  return result.rows[0].total === targetIds.length;
}

async function insertTargets(client, campaignId, targetType, targetIds) {
  if (targetType === 'category') {
    await client.query(
      `INSERT INTO campaign_categories (campaign_id, category_id)
       SELECT $1, id FROM UNNEST($2::uuid[]) AS selected(id)`,
      [campaignId, targetIds],
    );
  } else {
    await client.query(
      `INSERT INTO campaign_services (campaign_id, service_id)
       SELECT $1, id FROM UNNEST($2::uuid[]) AS selected(id)`,
      [campaignId, targetIds],
    );
  }
}

// The caller supplies a transaction client: the nonempty-target check is deferred.
async function createCampaign(client, campaign) {
  const result = await client.query(
    `INSERT INTO campaigns
       (title, description, target_type, starts_at, ends_at, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [
      campaign.title,
      campaign.description,
      campaign.targetType,
      campaign.startsAt,
      campaign.endsAt,
      campaign.createdBy,
    ],
  );
  const id = result.rows[0].id;
  await insertTargets(client, id, campaign.targetType, campaign.targetIds);
  return findCampaignById(id, client);
}

// Delete old targets before changing target_type because the typed FK is immediate.
// The caller holds a row lock and commits only after the new target set is inserted.
async function updateCampaign(client, id, changes) {
  if (changes.targetIds !== undefined) {
    await client.query('DELETE FROM campaign_categories WHERE campaign_id = $1', [id]);
    await client.query('DELETE FROM campaign_services WHERE campaign_id = $1', [id]);
  }

  const columns = {
    title: 'title',
    description: 'description',
    startsAt: 'starts_at',
    endsAt: 'ends_at',
    isPublished: 'is_published',
    targetType: 'target_type',
  };
  const entries = Object.entries(columns)
    .filter(([field]) => changes[field] !== undefined);
  if (entries.length > 0) {
    const assignments = entries.map(
      ([field, column], index) => `${column} = $${index + 2}`,
    );
    const result = await client.query(
      `UPDATE campaigns SET ${assignments.join(', ')} WHERE id = $1 RETURNING id`,
      [id, ...entries.map(([field]) => changes[field])],
    );
    if (result.rowCount === 0) return null;
  }

  if (changes.targetIds !== undefined) {
    await insertTargets(client, id, changes.targetType, changes.targetIds);
  }
  return findCampaignById(id, client);
}

async function listPublicCampaigns({ page, limit }, client) {
  const database = queryable(client);
  const whereClause = `WHERE ${publicWindowSql} AND ${hasEligibleServiceSql}`;
  const count = await database.query(
    `SELECT COUNT(*)::INTEGER AS total FROM campaigns c ${whereClause}`,
  );
  const result = await database.query(
    `SELECT c.* FROM campaigns c ${whereClause}
     ORDER BY c.starts_at DESC, c.id DESC
     LIMIT $1 OFFSET $2`,
    [limit, (page - 1) * limit],
  );
  return {
    items: result.rows.map(mapPublicCampaign),
    total: count.rows[0].total,
  };
}

async function findPublicCampaignById(id, client) {
  const result = await queryable(client).query(
    `SELECT c.* FROM campaigns c
     WHERE c.id = $1 AND ${publicWindowSql} AND ${hasEligibleServiceSql}`,
    [id],
  );
  return mapPublicCampaign(result.rows[0]);
}

async function listPublicCampaignCategories(id, client) {
  const result = await queryable(client).query(
    `SELECT DISTINCT category.id, category.name, category.slug
     FROM campaigns c
     JOIN LATERAL (${targetedServicesSql}) s ON TRUE
     JOIN categories category ON category.id = s.category_id
     WHERE c.id = $1
       AND ${publicWindowSql}
       AND ${publicServiceEligibilitySql}
     ORDER BY category.name ASC, category.id ASC`,
    [id],
  );
  return result.rows.map((row) => ({ id: row.id, name: row.name, slug: row.slug }));
}

const approvedSnapshotJoin = `
  LEFT JOIN LATERAL (
    SELECT snapshot.submission_id, snapshot.business_name
    FROM provider_verification_submissions submission
    JOIN provider_verification_snapshots snapshot
      ON snapshot.submission_id = submission.id
    WHERE submission.provider_id = p.id
      AND submission.status = 'verified'
    ORDER BY submission.submitted_at DESC, submission.id DESC
    LIMIT 1
  ) approved ON TRUE
`;

async function listPublicCampaignServices(id, { page, limit, categoryId }, client) {
  const database = queryable(client);
  const values = [id];
  const categoryFilter = categoryId ? 'AND s.category_id = $2' : '';
  if (categoryId) values.push(categoryId);
  const fromWhere = `
    FROM campaigns c
    JOIN LATERAL (${targetedServicesSql}) s ON TRUE
    WHERE c.id = $1
      AND ${publicWindowSql}
      AND ${publicServiceEligibilitySql}
      ${categoryFilter}
  `;
  const count = await database.query(
    `SELECT COUNT(*)::INTEGER AS total ${fromWhere}`,
    values,
  );
  const result = await database.query(
    `SELECT s.*, category.name AS category_name,
       CASE WHEN approved.submission_id IS NOT NULL
         THEN approved.business_name ELSE p.business_name END AS business_name,
       p.rating_average, p.rating_count, p.verification_status
     FROM campaigns c
     JOIN LATERAL (${targetedServicesSql}) s ON TRUE
     JOIN providers p ON p.id = s.provider_id
     JOIN categories category ON category.id = s.category_id
     ${approvedSnapshotJoin}
     WHERE c.id = $1
       AND ${publicWindowSql}
       AND ${publicServiceEligibilitySql}
       ${categoryFilter}
     ORDER BY s.created_at DESC, s.id DESC
     LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, limit, (page - 1) * limit],
  );
  return {
    items: result.rows.map(mapServiceCard),
    total: count.rows[0].total,
  };
}

module.exports = {
  createCampaign,
  findCampaignById,
  findPublicCampaignById,
  listAdminCampaigns,
  listPublicCampaignCategories,
  listPublicCampaigns,
  listPublicCampaignServices,
  lockCampaignById,
  targetIdsExist,
  updateCampaign,
};
