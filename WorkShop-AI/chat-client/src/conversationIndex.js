const { canonicalId, validateConversation } = require('./dto');

function compareRecent(left, right) {
  if (left.updatedAtMs !== right.updatedAtMs) return right.updatedAtMs - left.updatedAtMs;
  if (left.id < right.id) return 1;
  if (left.id > right.id) return -1;
  return 0;
}

function createConversationIndex() {
  let entries = new Map();
  let sorted = Object.freeze([]);
  let dirty = false;
  let lastRejection = null;

  function reset() {
    entries = new Map();
    sorted = Object.freeze([]);
    dirty = false;
  }

  function upsert(conversation) {
    lastRejection = null;
    const problem = validateConversation(conversation);
    if (problem) {
      lastRejection = problem;
      return 'rejected';
    }
    const id = canonicalId(conversation.id);
    const updatedAtMs = Date.parse(conversation.updatedAt);
    const existing = entries.get(id);
    if (existing && existing.updatedAtMs > updatedAtMs) return 'unchanged';
    if (existing && existing.updatedAtMs === updatedAtMs) {
      const merged = { ...existing.conversation, ...conversation, id };
      if (Object.keys(merged).every((key) => merged[key] === existing.conversation[key])) return 'unchanged';
      existing.conversation = Object.freeze(merged);
      dirty = true;
      return 'updated';
    }
    entries.set(id, {
      id,
      updatedAtMs,
      conversation: Object.freeze({ ...conversation, id }),
    });
    dirty = true;
    return existing ? 'updated' : 'added';
  }

  function upsertAll(conversations) {
    let added = 0;
    let updated = 0;
    let rejected = 0;
    for (const conversation of conversations) {
      const outcome = upsert(conversation);
      if (outcome === 'added') added += 1;
      if (outcome === 'updated') updated += 1;
      if (outcome === 'rejected') rejected += 1;
    }
    return { added, updated, rejected };
  }

  function touch(conversationId, at) {
    const entry = entries.get(canonicalId(conversationId));
    const atMs = Date.parse(at);
    if (!entry || Number.isNaN(atMs) || atMs <= entry.updatedAtMs) return false;
    entry.updatedAtMs = atMs;
    entry.conversation = Object.freeze({ ...entry.conversation, updatedAt: new Date(atMs).toISOString() });
    dirty = true;
    return true;
  }

  function count() {
    return entries.size;
  }

  function has(id) {
    return entries.has(canonicalId(id));
  }

  function get(id) {
    const entry = entries.get(canonicalId(id));
    return entry ? entry.conversation : null;
  }

  function snapshot() {
    if (dirty) {
      sorted = Object.freeze([...entries.values()].sort(compareRecent).map((entry) => entry.conversation));
      dirty = false;
    }
    return sorted;
  }

  return {
    count,
    get,
    getLastRejection: () => lastRejection,
    has,
    reset,
    snapshot,
    touch,
    upsert,
    upsertAll,
  };
}

module.exports = { compareRecent, createConversationIndex };
