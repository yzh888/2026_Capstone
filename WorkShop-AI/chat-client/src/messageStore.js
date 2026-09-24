const { canonicalId, validateMessage } = require('./dto');

function compareMessages(left, right) {
  if (left.sentAtMs !== right.sentAtMs) return left.sentAtMs - right.sentAtMs;
  if (left.id < right.id) return -1;
  if (left.id > right.id) return 1;
  return 0;
}

function createMessageStore() {
  let conversationId = null;
  let entries = new Map();
  let sorted = Object.freeze([]);
  let dirty = false;

  function reset(nextConversationId) {
    conversationId = nextConversationId == null ? null : canonicalId(nextConversationId);
    entries = new Map();
    sorted = Object.freeze([]);
    dirty = false;
  }

  let lastRejection = null;

  function add(message) {
    lastRejection = null;
    const problem = validateMessage(message);
    if (problem) {
      lastRejection = problem;
      return 'rejected';
    }
    if (conversationId === null || canonicalId(message.conversationId) !== conversationId) {
      lastRejection = 'Message belongs to another conversation.';
      return 'rejected';
    }
    const id = canonicalId(message.id);
    if (entries.has(id)) return 'duplicate';

    entries.set(id, {
      id,
      sentAtMs: Date.parse(message.sentAt),
      message: Object.freeze({ ...message, id, conversationId }),
    });
    dirty = true;
    return 'added';
  }

  function addAll(messages) {
    let added = 0;
    let rejected = 0;
    for (const message of messages) {
      const outcome = add(message);
      if (outcome === 'added') added += 1;
      if (outcome === 'rejected') rejected += 1;
    }
    return { added, rejected };
  }

  function count() {
    return entries.size;
  }

  function has(id) {
    return entries.has(canonicalId(id));
  }

  function snapshot() {
    if (dirty) {
      sorted = Object.freeze([...entries.values()].sort(compareMessages).map((entry) => entry.message));
      dirty = false;
    }
    return sorted;
  }

  return {
    add,
    addAll,
    count,
    getConversationId: () => conversationId,
    getLastRejection: () => lastRejection,
    has,
    reset,
    snapshot,
  };
}

module.exports = { compareMessages, createMessageStore };
