function normalizeSql(column) {
  return `BTRIM(regexp_replace(lower(translate(${column},'İIıŞşĞğÜüÖöÇçÂâÎîÛû','iiiSsGgUuOoCcAaIiUu')),'[^a-z0-9]+',' ','g'))`;
}
const activeCategoryPathSql = require('../../utils/active-category-sql').activeCategoryPathSql('c');
function createCatalogRepository() {
  return {
    async categories(after, limit, client) {
      return (await client.query(`SELECT c.id,c.parent_id,c.name,c.slug,c.is_active,c.updated_at
        FROM categories c WHERE c.is_active AND ${activeCategoryPathSql}
        AND ($1::uuid IS NULL OR c.id>$1) ORDER BY c.id LIMIT $2`, [after, limit + 1])).rows;
    },
    async activeCategories(ids, client) {
      return (await client.query(`SELECT c.id FROM categories c WHERE c.is_active
        AND ${activeCategoryPathSql} AND c.id=ANY($1::uuid[])`, [ids])).rows;
    },
    async locations(args, client) {
      return (await client.query(`SELECT id,country_code,city,district,latitude,longitude,updated_at FROM locations WHERE visibility='public' AND ($1::text IS NULL OR country_code=$1) AND ${normalizeSql('city')}=$2 AND ($3::text IS NULL OR ${normalizeSql('district')}=$3) ORDER BY id LIMIT $4`, [args.country_code, args.city, args.district, args.limit + 1])).rows;
    },
    // Private locations (migration 018) are exact customer addresses: only their owner may use one.
    async location(id, userId, client) {
      return (await client.query("SELECT id,country_code,city,district,latitude,longitude,updated_at FROM locations WHERE id=$1 AND (visibility='public' OR owner_user_id=$2)", [id, userId])).rows[0] || null;
    },
    async matchingPlaceLabel(label, client) {
      // Search all catalogue rows, not model-provided geographic filters.
      return (await client.query(`SELECT id,country_code,city,district FROM locations
        WHERE visibility='public' AND (${normalizeSql('city')}=$1 OR ${normalizeSql('district')}=$1) ORDER BY id LIMIT 11`, [label])).rows;
    },
    async publicPlaceMentionExists(body, client) {
      const normalized = ` ${require('../services/location.service').normalizePlaceLabel(body)} `;
      return (await client.query(`SELECT EXISTS (SELECT 1 FROM locations
        WHERE visibility='public' AND (
          (length(${normalizeSql('city')})>0 AND strpos($1,' ' || ${normalizeSql('city')} || ' ')>0)
          OR (length(${normalizeSql('district')})>0 AND strpos($1,' ' || ${normalizeSql('district')} || ' ')>0)
        )) AS mentioned`, [normalized])).rows[0].mentioned;
    },
  };
}
module.exports = { createCatalogRepository };
