// Valid only for one AI-serving Node process. No cross-process coordination.
const { AppError } = require('../../utils/app-error');

function createTurnGuard() {
  const active = new Map();
  function reserve(conversationId, requestId, hash) {
    const existing = active.get(conversationId);
    if (existing) {
      if (existing.requestId === requestId && existing.hash !== hash) {
        throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Request ID was used for different input.');
      }
      if (existing.requestId === requestId && existing.turnId) {
        return { acquired: false, turnId: existing.turnId };
      }
      throw new AppError(409, 'TURN_IN_PROGRESS', 'A turn is already processing in this conversation.');
    }
    const entry = { requestId, hash, turnId: null };
    active.set(conversationId, entry);
    return {
      acquired: true,
      setTurnId(id) { entry.turnId = id; },
      release() { if (active.get(conversationId) === entry) active.delete(conversationId); },
    };
  }
  return { reserve, isActive: (id) => active.has(id), size: () => active.size };
}

module.exports = { createTurnGuard };
