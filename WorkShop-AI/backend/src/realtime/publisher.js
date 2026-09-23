const { serverConfig } = require('../config/env');

// Live delivery of committed chat events. Event names and payloads are
// described in the README section "Live chat delivery".

let io = null;

// Called by the realtime server once it is attached, and with null on close.
function setIo(instance) {
  io = instance;
}

// PostgreSQL returns UUIDs in lowercase, but validation also accepts uppercase
// input. Room names and event ids always use the lowercase form so that one
// conversation never maps to two rooms.
function canonicalUuid(value) {
  return String(value).toLowerCase();
}

function conversationRoom(conversationId) {
  return `conversation:${canonicalUuid(conversationId)}`;
}

function userRoom(userId) {
  return `user:${canonicalUuid(userId)}`;
}

// Delivery must never fail the HTTP request that produced the event.
function emitToRooms(rooms, event, payload) {
  if (!io) return false;

  try {
    io.to(rooms).emit(event, payload);
    return true;
  } catch (error) {
    if (serverConfig.nodeEnv !== 'test') {
      console.error(`Realtime delivery of ${event} failed`, error);
    }
    return false;
  }
}

// Reaches every socket subscribed to the conversation plus the recipient's
// personal room, so a recipient who has never opened the conversation still
// hears about it.
function publishMessageCreated({ conversationId, message, recipientUserId }) {
  const canonicalConversationId = canonicalUuid(conversationId);

  return emitToRooms(
    [conversationRoom(canonicalConversationId), userRoom(recipientUserId)],
    'message:new',
    { conversationId: canonicalConversationId, message },
  );
}

function publishConversationCreated({ conversation, recipientUserId }) {
  return emitToRooms(
    [userRoom(recipientUserId)],
    'conversation:created',
    { conversation },
  );
}

module.exports = {
  canonicalUuid,
  conversationRoom,
  publishConversationCreated,
  publishMessageCreated,
  setIo,
  userRoom,
};
