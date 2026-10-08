const RETRYABLE_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504]);
const AUTH_STATUS_CODES = new Set([401, 403]);
// Roughly twice the largest expected response under the draft field limits.
const MAX_RESPONSE_BYTES = 128 * 1024;

function clientError(code, retryable, message, retryAfterMs = null) {
  const error = new Error(message);
  error.code = code;
  error.retryable = retryable;
  error.retryAfterMs = retryAfterMs;
  return error;
}

// Retry-After may be a number of seconds or an HTTP date.
function parseRetryAfter(value, now = Date.now()) {
  if (!value) return null;

  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }

  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - now);
}

function errorForStatus(response) {
  const status = response.status;

  if (RETRYABLE_STATUS_CODES.has(status)) {
    return clientError(
      status === 429 ? 'RATE_LIMITED' : 'SERVICE_UNAVAILABLE',
      true,
      `The review analysis service returned HTTP ${status}.`,
      parseRetryAfter(response.headers.get('retry-after')),
    );
  }

  if (AUTH_STATUS_CODES.has(status)) {
    return clientError('SERVICE_AUTH_FAILED', false, `The review analysis service refused access (HTTP ${status}).`);
  }

  return clientError('REQUEST_REJECTED', false, `The review analysis service rejected the request (HTTP ${status}).`);
}

// Releases the connection without reading the body.
async function discardBody(response) {
  try {
    await response.body?.cancel();
  } catch {
    // Keep the original service error; a failed cleanup is not reported.
  }
}

// Stops reading and cancels the stream as soon as the body passes the limit.
async function readBodyText(response) {
  if (!response.body) return '';

  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    size += value.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => {});
      throw clientError(
        'RESPONSE_TOO_LARGE',
        false,
        `The review analysis response is larger than ${MAX_RESPONSE_BYTES} bytes.`,
      );
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

// With redirect: 'error', Node's fetch rejects with this cause instead of following.
function isRefusedRedirect(error) {
  return error?.cause?.message === 'unexpected redirect';
}

// Returns the parsed JSON body; the caller validates it.
async function requestReviewAnalysis(payload, { serviceUrl, timeoutMs, signal } = {}) {
  if (!serviceUrl) {
    throw clientError('SERVICE_NOT_CONFIGURED', false, 'The review analysis service URL is not configured.');
  }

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

  try {
    const response = await fetch(serviceUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: controller.signal,
    });

    if (!response.ok) {
      const error = errorForStatus(response);
      await discardBody(response);
      throw error;
    }

    const text = await readBodyText(response);
    try {
      return JSON.parse(text);
    } catch {
      throw clientError('INVALID_JSON', true, 'The review analysis service returned invalid JSON.');
    }
  } catch (error) {
    if (error.code && typeof error.retryable === 'boolean') throw error;

    if (error.name === 'AbortError') {
      if (timedOut) {
        throw clientError('TIMEOUT', true, 'The review analysis service timed out.');
      }
      throw clientError('CANCELLED', true, 'The review analysis request was cancelled.');
    }

    if (isRefusedRedirect(error)) {
      throw clientError(
        'REDIRECT_NOT_ALLOWED',
        false,
        'The review analysis service answered with a redirect, which is not followed.',
      );
    }

    throw clientError('NETWORK_ERROR', true, 'The review analysis service is unreachable.');
  } finally {
    clearTimeout(timeout);
    if (signal) signal.removeEventListener('abort', cancel);
  }
}

module.exports = { MAX_RESPONSE_BYTES, parseRetryAfter, requestReviewAnalysis };
