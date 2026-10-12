const { createAbortError } = require('./readScheduler');

function invalidResponseError(detail) {
  const error = new Error(`The server returned an unusable list response: ${detail}`);
  error.name = 'InvalidResponseError';
  error.code = 'INVALID_RESPONSE';
  return error;
}

async function runCountVerifiedScan({
  collection,
  fetch,
  pageLimit,
  maxPagesPerPass,
  cursor = {},
  signal = null,
  firstCoversPageOne = true,
  refreshAll = false,
}) {
  const limit = pageLimit;
  let reads = 0;
  let total = cursor.total ?? null;

  function checkAbort() {
    if (signal && signal.aborted) throw createAbortError();
  }

  function ingest(items) {
    const result = collection.ingest(items);
    if (result.rejected > 0) {
      throw invalidResponseError(`${result.rejected} item(s) failed validation`);
    }
    return result.added;
  }

  async function read(kind, page, requestLimit) {
    checkAbort();
    const body = await fetch[kind](page, requestLimit, signal);
    reads += 1;
    checkAbort();
    return body;
  }

  function finish(status, extra = {}) {
    const nextPage = status === 'incomplete' ? cursor.nextPage : null;
    if (status !== 'incomplete') {
      cursor.nextPage = null;
      cursor.total = null;
    }
    return { status, total, reads, nextPage, ...extra };
  }

  function checkCounts(known, added) {
    if (known > total) return finish('inconsistent', { reason: 'local_count_above_total' });
    if (known === total && added > 0) {
      return finish('inconsistent', { reason: 'unknown_ids_at_matching_count' });
    }
    return null;
  }

  let page = cursor.nextPage;
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(total)) {
    // Capture the count before awaiting a response; live messages can arrive meanwhile.
    const known = collection.count();
    const firstLimit = refreshAll || known < limit ? limit : 1;
    const first = await read('first', 1, firstLimit);
    total = first.total;
    const problem = checkCounts(known, ingest(first.items));
    if (problem) return problem;
    if ((!refreshAll && known === total) || (firstLimit === limit && total <= limit)) {
      return finish('synced');
    }
    page = refreshAll ? 1 : Math.max(firstCoversPageOne ? 2 : 1, Math.floor(known / limit) + 1);
    cursor.nextPage = page;
    cursor.total = total;
  }

  while (reads < maxPagesPerPass) {
    const lastPage = Math.max(1, Math.ceil(total / limit));
    const known = collection.count();
    if (page > lastPage) {
      const verification = await read('verify', 1, 1);
      total = verification.total;
      const problem = checkCounts(known, ingest(verification.items));
      if (problem) return problem;
      if (known === total) return finish('synced');
      page = 1;
    } else {
      const body = await read('page', page, limit);
      // Empty pages past the end have no usable total. Verify against page 1 next.
      if (body.items.length === 0) {
        page = lastPage + 1;
      } else {
        total = body.total;
        const problem = checkCounts(known, ingest(body.items));
        if (problem) return problem;
        if (!refreshAll && known === total) return finish('synced');
        page += 1;
      }
    }
    cursor.nextPage = page;
    cursor.total = total;
  }

  return finish('incomplete');
}

module.exports = { invalidResponseError, runCountVerifiedScan };
