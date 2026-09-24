function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function isTimestamp(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function canonicalId(value) {
  return String(value).trim().toLowerCase();
}

function validateMessage(message) {
  if (!message || typeof message !== 'object') return 'Message must be an object.';
  if (!isNonEmptyString(message.id)) return 'Message id must be a non-empty string.';
  if (!isNonEmptyString(message.conversationId)) {
    return 'Message conversationId must be a non-empty string.';
  }
  if (!isNonEmptyString(message.senderId)) return 'Message senderId must be a non-empty string.';
  if (typeof message.body !== 'string') return 'Message body must be a string.';
  if (!isTimestamp(message.sentAt)) return 'Message sentAt must be an ISO timestamp.';
  return null;
}

function validateConversation(conversation) {
  if (!conversation || typeof conversation !== 'object') return 'Conversation must be an object.';
  if (!isNonEmptyString(conversation.id)) return 'Conversation id must be a non-empty string.';
  if (!isNonEmptyString(conversation.customerId)) {
    return 'Conversation customerId must be a non-empty string.';
  }
  if (!isNonEmptyString(conversation.providerId)) {
    return 'Conversation providerId must be a non-empty string.';
  }
  if (!isTimestamp(conversation.createdAt)) return 'Conversation createdAt must be an ISO timestamp.';
  if (!isTimestamp(conversation.updatedAt)) return 'Conversation updatedAt must be an ISO timestamp.';
  return null;
}

function validatePage(body, listKey) {
  if (!body || typeof body !== 'object') return 'Response must be an object.';
  if (!Array.isArray(body[listKey])) return `Response ${listKey} must be an array.`;
  const pagination = body.pagination;
  if (!pagination || typeof pagination !== 'object') return 'Response pagination is missing.';
  if (!Number.isInteger(pagination.total) || pagination.total < 0) {
    return 'Response pagination.total must be a non-negative integer.';
  }
  return null;
}

module.exports = {
  canonicalId,
  validateConversation,
  validateMessage,
  validatePage,
};
