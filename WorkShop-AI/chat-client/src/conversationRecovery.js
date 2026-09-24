const { canonicalId, validatePage } = require('./dto');
const { invalidResponseError, runCountVerifiedScan } = require('./countVerifiedScan');

function messagesPath(conversationId, page, limit) {
  const id = encodeURIComponent(canonicalId(conversationId));
  return `/conversations/${id}/messages?page=${page}&limit=${limit}`;
}

function parseMessagePage(body) {
  const problem = validatePage(body, 'messages');
  if (problem) throw invalidResponseError(problem);
  return { items: body.messages, total: body.pagination.total };
}

async function runRecoveryPass({
  conversationId,
  store,
  read,
  pageLimit,
  maxPagesPerPass,
  cursor,
  signal,
}) {
  const id = canonicalId(conversationId);
  if (store.getConversationId() !== id) {
    throw new Error('The message store is not set to the conversation being recovered.');
  }

  const fetchPage = async (page, limit, abortSignal) =>
    parseMessagePage(await read(messagesPath(id, page, limit), abortSignal));

  return runCountVerifiedScan({
    collection: {
      count: () => store.count(),
      ingest: (items) => store.addAll(items),
    },
    fetch: { first: fetchPage, page: fetchPage, verify: fetchPage },
    pageLimit,
    maxPagesPerPass,
    cursor,
    signal,
  });
}

module.exports = { messagesPath, parseMessagePage, runRecoveryPass };
