const EXPO_SEND_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
const RETRYABLE_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504]);

function pushError(code, retryable, message) {
  const error = new Error(message);
  error.code = code;
  error.retryable = retryable;
  return error;
}

// Never put the response body in the error: it can echo push tokens.
async function postJson(url, payload, { accessToken, timeoutMs, signal }) {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const cancel = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', cancel, { once: true });
  }

  function abortError() {
    if (timedOut) return pushError('PUSH_TIMEOUT', true, 'Expo push request timed out.');
    return pushError('PUSH_CANCELLED', true, 'Expo push request was cancelled.');
  }

  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: controller.signal,
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      if (RETRYABLE_STATUS_CODES.has(response.status)) {
        const code = response.status === 429 ? 'PUSH_RATE_LIMITED' : 'PUSH_SERVICE_UNAVAILABLE';
        throw pushError(code, true, `Expo push service returned HTTP ${response.status}.`);
      }
      throw pushError('PUSH_REQUEST_REJECTED', false, `Expo push service rejected the request (HTTP ${response.status}).`);
    }

    try {
      return await response.json();
    } catch {
      // The body read also stops when the request is aborted; that is a
      // timeout or shutdown, not a malformed response.
      if (controller.signal.aborted) throw abortError();
      throw pushError('PUSH_INVALID_RESPONSE', true, 'Expo push service returned invalid JSON.');
    }
  } catch (error) {
    if (error.code && typeof error.retryable === 'boolean') throw error;
    if (controller.signal.aborted) throw abortError();
    throw pushError('PUSH_NETWORK_ERROR', true, 'Expo push service could not be reached.');
  } finally {
    clearTimeout(timeout);
    if (signal) signal.removeEventListener('abort', cancel);
  }
}

// Returns one ticket per message, in the same order.
async function sendPushMessages(messages, options) {
  const body = await postJson(EXPO_SEND_URL, messages, options);
  if (!Array.isArray(body?.data) || body.data.length !== messages.length) {
    throw pushError('PUSH_INVALID_RESPONSE', true, 'Expo push service returned an unexpected ticket list.');
  }
  return body.data;
}

// Returns an object keyed by ticket id. Receipts that are not ready yet are
// simply missing from it.
async function getPushReceipts(ticketIds, options) {
  const body = await postJson(EXPO_RECEIPTS_URL, { ids: ticketIds }, options);
  if (!body?.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
    throw pushError('PUSH_INVALID_RESPONSE', true, 'Expo push service returned an unexpected receipt list.');
  }
  return body.data;
}

function createExpoPushClient({ accessToken, timeoutMs }) {
  return {
    send: (messages, { signal } = {}) => sendPushMessages(messages, { accessToken, timeoutMs, signal }),
    getReceipts: (ticketIds, { signal } = {}) => getPushReceipts(ticketIds, { accessToken, timeoutMs, signal }),
  };
}

module.exports = { createExpoPushClient, getPushReceipts, sendPushMessages };
