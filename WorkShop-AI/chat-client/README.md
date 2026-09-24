# workshop-ai-chat-client

A framework-independent client for the WorkShop AI chat API. It receives live Socket.IO events and reads saved messages over HTTP to recover missed history. It keeps messages for the selected conversation and an index of the user's conversations.

The package has no dependencies. It needs an injected Socket.IO client, a fresh authorized HTTP adapter and the host application's shared session refresh. It supports browsers and Node.js 20+. It does not provide chat pages, persistent storage, send retries or server-side send idempotency.

## Setup

```js
import { io } from 'socket.io-client';
import { createChatClient } from 'workshop-ai-chat-client';

const client = createChatClient({
  socketUrl: 'http://localhost:3001',
  createSocket: (url, options) => io(url, options),
  getAccessToken: () => auth.accessToken,
  refreshSession: () => auth.refreshSession(),
  http: { get: (path, { signal }) => readChatApi(path, signal) },
  onConnectionState: ({ status, reason }) => {},
  onConversations: ({ conversations, sync }) => {},
  onMessages: ({ conversationId, messages, sync }) => {},
  onActivity: ({ kind, conversationId, serviceRequestId, message }) => {},
  onError: ({ code, message }) => {},
});

client.start({ userId: user.id, generation: auth.generation });
client.selectConversation(conversationId);
client.messageSent(conversationId, response.message);
client.setActive(document.visibilityState === 'visible');
client.stop();
```

`http.get(path, { signal })` receives a path relative to `/api/v1`, such as `/conversations/<id>/messages?page=1&limit=100`. Each call must make a fresh request: bypass application/browser caches and older cached requests. Return the parsed JSON body. Support cancellation with `AbortError`.

The HTTP adapter handles a 401 by using the host's shared refresh and retrying once. Reject with an error containing `status`, `code` and, for 429, `retryAfterMs`. A 401 that remains after refresh ends the chat session. `refreshSession()` must update the token before resolving; reject with `{ status: 401 }` for a terminal refresh failure. Network errors and rate limits do not mean the user is signed out.

Use the same refresh operation for HTTP and socket authentication, sharing an in-flight refresh when needed. Keep the injected socket options `autoConnect`, `forceNew`, `reconnection` and `auth`. Other options, such as `path` or `transports`, may be added.

## Methods and callbacks

| Method | Effect |
| --- | --- |
| `start({ userId, generation })` | Starts a session, discovery and one socket. An existing session is stopped first. |
| `stop()` | Cancels reads and timers, disconnects, clears all data and the selected conversation, and emits empty snapshots. |
| `selectConversation(id \| null)` | Clears the old message store, subscribes to the new conversation and reads its history. May be called before start. |
| `messageSent(id, message)` | Accepts a confirmed REST send response. Optimistic messages must stay outside this store. |
| `setActive(boolean)` | Pauses periodic work while false. On resuming, checks for missed data and reconnects if needed. A running pass may finish while paused. |
| `refresh()` | Requests discovery and history recovery, and reconnects a disconnected socket. |
| `getState()` | Returns session, connection, selection, sync counts and read-budget state. |

Select `null` before selecting the same conversation again to force a reload. After logout or account/permission-scope changes, stop the previous session and start a new one. The host must choose the new account's conversation explicitly.

- `onConnectionState` reports `disconnected`, `connecting`, `connected` or `auth_failed`, with a reason.
- `onMessages` supplies the full cached snapshot and its sync state. Messages and their array are frozen; the array keeps its identity until data changes. Copy it if the UI needs to sort or edit a local view.
- `onConversations` supplies the frozen conversation snapshot ordered by `updatedAt DESC, id DESC` and its sync state.
- `onActivity` reports `message:new` and `conversation:created` events, including conversations that are not selected. `serviceRequestId` may be null while an unknown conversation is being discovered.
- `onError` reports handled errors with a code and relevant details.

Sync status is `idle`, `syncing`, `synced`, `incomplete`, `inconsistent`, `error` or `paused`. Message sync also supports `unavailable` and reports whether the socket is subscribed. A subscription denial or HTTP 403/404 cancels that conversation's reads, clears its cached messages and blocks late results. Reselect it explicitly to retry.

## Recovery

Messages are deduplicated by persisted ID. When connected, the client subscribes before reading history. If the socket or acknowledgement is unavailable, it can still read through HTTP. Subscriptions and HTTP reads do not make live delivery guaranteed.

A message check captures the local count before sending the request, then compares it with the server total. A mismatch triggers a paginated scan. The cursor saves progress after each successful read, so a one-read batch can still continue. After scanning, a fresh first-page count verifies completeness. Empty pages beyond the end are not treated as a real total of zero. If the local count exceeds the total, data is retained and the state becomes `inconsistent`.

Conversation discovery refreshes existing metadata as well as finding new IDs. It first reads a recent page, then scans in stable `sort=created` order if the collection is larger than one page. It does not stop just because the conversation count is unchanged. A conversation created over REST with no events or messages is found by periodic discovery.

These checks assume messages and conversations are append-only within the current authorized scope and that `pagination.total` and the items come from the same database statement. Message synchronization is verified at the time of a read. Multiple pages are not a database snapshot; activity during a conversation scan may need the next event or scan to update it.

Messages are displayed by `sentAt`, then `id`. The API exposes milliseconds, so messages stored in the same millisecond may be displayed in a different tie order from the database's microsecond timestamps.

## Connection and limits

- Ordinary transport failures use Socket.IO reconnection. On reconnect the client resubscribes and checks saved data.
- The client records the expiry of the token actually used for the socket. If that token expires after the host has already refreshed it, it reconnects with the new token without refreshing again.
- A server disconnect while the connection token is still valid is left for an explicit `refresh()` or `setActive(true)` call. HTTP checks can continue.
- A rejected handshake token gets one shared refresh attempt. A second rejection, a terminal refresh failure, or HTTP 401 ends the session and clears data.
- Reads share one queue and honor HTTP 429 and `Retry-After`. The default allowance is 40 reads per 15 minutes, leaving part of the backend's 100-request allowance for other work. Other tabs and host requests are not counted by this module.

| Option | Default |
| --- | --- |
| `pageLimit` | `100` |
| `maxPagesPerPass` | `20` |
| `batchDelayMs` | `1000` |
| `checkIntervalMs` | `90000` |
| `discoveryIntervalMs` | `180000` |
| `ackTimeoutMs` | `5000` |
| `retryDelaysMs` | `[2000, 5000, 15000, 30000]` |
| `maxReadsPerWindow`, `windowMs` | `40`, `900000` |
| `retryAfterDefaultMs`, `maxRateLimitRetries` | `60000`, `3` |
| `tokenExpirySkewMs` | `5000` |

The page budget limits each batch, not the total history. Large scans may span several rate-limit windows. Discovery reads every conversation page to refresh metadata; adjust its interval for larger accounts. Avoid running separate chat polling alongside this module after integration has been tested.

## Vite integration

Add `socket.io-client` and `"workshop-ai-chat-client": "file:../chat-client"` to the frontend dependencies. This package uses CommonJS, so linked-package consumption needs both settings in `vite.config.ts`:

```ts
export default defineConfig({
  optimizeDeps: { include: ['workshop-ai-chat-client'] },
  build: { commonjsOptions: { include: [/chat-client/, /node_modules/] } },
});
```

Types are provided in `src/index.d.ts`. Frontend page wiring and browser integration tests remain separate work.

## Tests

From `backend`, run:

```powershell
npm.cmd test -- --runTestsByPath tests/chat-client.unit.test.js tests/chat-client.socket.test.js tests/chat-client.integration.test.js
npm.cmd test
```

The unit suite uses controlled dependencies and clocks. The socket suite uses the real Socket.IO server with stubbed permissions. Integration tests use the actual API and PostgreSQL through the existing temporary-schema helper.
