const { Server } = require('socket.io');
const { z } = require('zod');
const { serverConfig } = require('../config/env');
const supportService = require('../services/support.service');
const { AppError } = require('../utils/app-error');
const { uuidSchema } = require('../validators/common.validators');
const publisher = require('./publisher');
const { authenticateSocket } = require('./socket-auth');

// Socket.IO server for live chat delivery, attached to the REST API's HTTP
// server. Sending stays on the REST endpoints; sockets only receive. The
// client/server event contract is described in the README section
// "Live chat delivery".

const conversationPayloadSchema = z
  .object({ conversationId: uuidSchema })
  .strict();

let io = null;

function replyWith(ack) {
  return typeof ack === 'function' ? ack : () => {};
}

function parseConversationId(payload) {
  const result = conversationPayloadSchema.safeParse(payload);

  if (!result.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed.');
  }

  return publisher.canonicalUuid(result.data.conversationId);
}

// Clients receive an error code only; internal details stay in the server log.
function errorReply(error) {
  if (error instanceof AppError) {
    return { ok: false, error: { code: error.code, message: error.message } };
  }

  if (serverConfig.nodeEnv !== 'test') {
    console.error('Realtime event handler failed', error);
  }

  return {
    ok: false,
    error: { code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred.' },
  };
}

// Each subscribe or unsubscribe for a conversation gets the next request number
// on that socket. Authorization is asynchronous, so a subscribe that finishes
// after a newer request for the same conversation must not change the room;
// the newest request decides the final membership.
function recordConversationRequest(socket, conversationId) {
  const requests = socket.data.conversationRequests;
  const requestNumber = (requests.get(conversationId) || 0) + 1;
  requests.set(conversationId, requestNumber);
  return requestNumber;
}

function isLatestConversationRequest(socket, conversationId, requestNumber) {
  return socket.data.conversationRequests.get(conversationId) === requestNumber;
}

async function subscribe(socket, payload, ack) {
  const reply = replyWith(ack);

  try {
    const conversationId = parseConversationId(payload);
    const requestNumber = recordConversationRequest(socket, conversationId);
    const { userId, roles } = socket.data.auth;

    await supportService.authorizeConversation(conversationId, userId, roles);

    if (!isLatestConversationRequest(socket, conversationId, requestNumber)) {
      reply({
        ok: false,
        error: {
          code: 'SUBSCRIPTION_SUPERSEDED',
          message: 'A newer request for this conversation replaced this one.',
        },
      });
      return;
    }

    await socket.join(publisher.conversationRoom(conversationId));
    reply({ ok: true, conversationId });
  } catch (error) {
    reply(errorReply(error));
  }
}

// Leaves only the conversation room. The personal room stays for the whole
// connection, so messages addressed to this user are still delivered.
async function unsubscribe(socket, payload, ack) {
  const reply = replyWith(ack);

  try {
    const conversationId = parseConversationId(payload);
    recordConversationRequest(socket, conversationId);
    await socket.leave(publisher.conversationRoom(conversationId));
    reply({ ok: true, conversationId });
  } catch (error) {
    reply(errorReply(error));
  }
}

// The token was valid at connection time. Once it expires the socket is
// disconnected and the client reconnects with a fresh token.
function disconnectAtTokenExpiry(socket) {
  const remainingMs = Math.max(socket.data.auth.expiresAt - Date.now(), 0);
  const timer = setTimeout(() => socket.disconnect(true), remainingMs);
  socket.on('disconnect', () => clearTimeout(timer));
}

function handleConnection(socket) {
  socket.data.conversationRequests = new Map();
  socket.join(publisher.userRoom(socket.data.auth.userId));
  disconnectAtTokenExpiry(socket);

  socket.on('conversation:subscribe', (payload, ack) => {
    subscribe(socket, payload, ack);
  });
  socket.on('conversation:unsubscribe', (payload, ack) => {
    unsubscribe(socket, payload, ack);
  });
}

function attachRealtime(httpServer) {
  if (io) {
    throw new Error('The realtime server is already attached.');
  }

  io = new Server(httpServer, {
    cors: {
      origin: serverConfig.corsOrigins,
      credentials: true,
    },
  });

  io.use(authenticateSocket);
  io.on('connection', handleConnection);
  publisher.setIo(io);

  return io;
}

function getIo() {
  return io;
}

// Called after a suspension commits. Disconnect every currently connected socket for this user, including sockets outside the personal room.
function disconnectUserSockets(userId) {
  if (!io) return 0;

  let disconnected = 0;

  for (const socket of io.sockets.sockets.values()) {
    if (socket.data.auth?.userId === userId) {
      socket.disconnect(true);
      disconnected += 1;
    }
  }

  return disconnected;
}

// Disconnects every client and closes the HTTP server the realtime server is
// attached to, so callers must not close that HTTP server as well. A second
// call does nothing.
function closeRealtime() {
  return new Promise((resolve, reject) => {
    if (!io) {
      resolve();
      return;
    }

    const closing = io;
    io = null;
    publisher.setIo(null);
    closing.close((error) => (error ? reject(error) : resolve()));
  });
}

module.exports = {
  attachRealtime,
  closeRealtime,
  disconnectUserSockets,
  getIo,
};