async function getServiceCategories(args, ctx) {
  const context = ctx.cursorContext(args);
  const after = ctx.locationService.readCursor(args.cursor, context);
  if (after && after.length !== 1) ctx.fail('INVALID_REFERENCE');
  const rows = await ctx.catalog.categories(after?.[0] || null, args.limit, ctx.client);
  const selected = rows.slice(0, args.limit);
  const categories = selected.map(row => ({ id: row.id, parent_id: row.parent_id, name: row.name, slug: row.slug, is_active: true,
    evidence_ids: ['id', 'parent_id', 'name', 'slug', 'is_active'].map(field => ctx.fact('/category/' + field, row[field],
      { table: 'categories', id: row.id, updated: row.updated_at })) }));
  return { data: { categories, has_more: rows.length > args.limit,
    next_cursor: rows.length > args.limit ? ctx.locationService.issueCursor([selected.at(-1).id], context, 86400000) : null }, empty: !categories.length };
}
module.exports = { getServiceCategories };
