const { normalizePlaceLabel } = require('../services/location.service');
async function resolveLocation(args, ctx) {
  const rows = await ctx.catalog.locations({ ...args, city: normalizePlaceLabel(args.city),
    district: args.district === null ? null : normalizePlaceLabel(args.district) }, ctx.client);
  const matches = rows.slice(0, args.limit).map(row => ({
    location_ref: ctx.locationService.issueLocation(row.id, ctx.scope), location_id: row.id,
    country_code: row.country_code, city: row.city, district: row.district,
    latitude: row.latitude === null ? null : Number(row.latitude), longitude: row.longitude === null ? null : Number(row.longitude),
    precision: 'area_centre',
    evidence_ids: ['id', 'country_code', 'city', 'district', 'latitude', 'longitude'].map(field =>
      ctx.fact('/location/' + field, ['latitude', 'longitude'].includes(field) && row[field] !== null ? Number(row[field]) : row[field],
        { table: 'locations', id: row.id, updated: row.updated_at })),
  }));
  return { data: { matches, ambiguous: rows.length > 1 }, empty: !matches.length };
}
module.exports = { resolveLocation };
