const { getServiceCategories } = require('./get-service-categories');
const AI_CATEGORY_PAGE_LIMIT = 5, AI_CATEGORY_MAX_PAGES = 4;
// Execution details after autonomous selection, never a business/tool router.
async function getAiServiceCatalogue(_args, ctx) {
  const categories = [];
  let cursor = null, hasMore = false;
  for (let page = 0; page < AI_CATEGORY_MAX_PAGES; page++) {
    ctx.checkDeadline();
    const checkpoint = ctx.checkpoint();
    const output = await getServiceCategories({ cursor, limit: AI_CATEGORY_PAGE_LIMIT }, ctx);
    ctx.checkDeadline();
    // Validate actual page facts before authorizing its continuation token.
    const validated = ctx.validatePage(output, checkpoint);
    const data = { categories: [...categories, ...validated.data.categories],
      next_cursor: null, has_more: validated.data.has_more };
    if (!ctx.fits(data)) {
      ctx.restore(checkpoint);
      if (!categories.length) ctx.fail('TOOL_RESULT_LIMIT');
      hasMore = true; break;
    }
    categories.push(...validated.data.categories);
    hasMore = validated.data.has_more;
    if (!hasMore) break;
    if (typeof validated.data.next_cursor !== 'string' || !validated.data.next_cursor) ctx.fail('INVALID_REFERENCE');
    // Only this immediately preceding validated page can supply the next token.
    cursor = validated.data.next_cursor;
  }
  return { data: { categories, next_cursor: null, has_more: hasMore }, empty: !categories.length };
}
module.exports = { getAiServiceCatalogue, AI_CATEGORY_PAGE_LIMIT, AI_CATEGORY_MAX_PAGES };
