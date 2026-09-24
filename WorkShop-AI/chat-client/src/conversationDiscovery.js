const { validatePage } = require('./dto');
const { invalidResponseError, runCountVerifiedScan } = require('./countVerifiedScan');

function conversationsPath(sort, page, limit) {
  return `/conversations?sort=${sort}&page=${page}&limit=${limit}`;
}

function parseConversationPage(body) {
  const problem = validatePage(body, 'conversations');
  if (problem) throw invalidResponseError(problem);
  return { items: body.conversations, total: body.pagination.total };
}

async function runDiscoveryPass({ index, read, pageLimit, maxPagesPerPass, cursor, signal }) {
  const fetchSorted = (sort) => async (page, limit, abortSignal) =>
    parseConversationPage(await read(conversationsPath(sort, page, limit), abortSignal));

  return runCountVerifiedScan({
    collection: {
      count: () => index.count(),
      ingest: (items) => index.upsertAll(items),
    },
    fetch: {
      first: fetchSorted('recent'),
      page: fetchSorted('created'),
      verify: fetchSorted('created'),
    },
    pageLimit,
    maxPagesPerPass,
    cursor,
    signal,
    firstCoversPageOne: false,
    refreshAll: true,
  });
}

module.exports = { conversationsPath, parseConversationPage, runDiscoveryPass };
