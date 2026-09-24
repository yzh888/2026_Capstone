function createAbortError() {
  const error = new Error('The read was aborted.');
  error.name = 'AbortError';
  return error;
}

function isAbortError(error) {
  return Boolean(error) && error.name === 'AbortError';
}

function isRateLimitError(error) {
  return Boolean(error) && error.status === 429;
}

function createReadScheduler({
  maxReadsPerWindow = 40,
  windowMs = 15 * 60 * 1000,
  retryAfterDefaultMs = 60 * 1000,
  maxRateLimitRetries = 3,
  onStateChange = null,
} = {}) {
  const queue = [];
  const startedAt = [];
  let running = false;
  let pausedUntil = 0;
  let timer = null;

  function prune(now) {
    while (startedAt.length > 0 && startedAt[0] + windowMs <= now) {
      startedAt.shift();
    }
  }

  function nextAvailableAt(now) {
    prune(now);
    let at = now;
    if (startedAt.length >= maxReadsPerWindow) {
      at = Math.max(at, startedAt[0] + windowMs);
    }
    if (pausedUntil > at) at = pausedUntil;
    return at;
  }

  function getState() {
    const now = Date.now();
    prune(now);
    const resumeAt = queue.length > 0 || pausedUntil > now ? nextAvailableAt(now) : null;
    return {
      queued: queue.length,
      readsInWindow: startedAt.length,
      running,
      paused: resumeAt !== null && resumeAt > now,
      resumeAt: resumeAt !== null && resumeAt > now ? resumeAt : null,
      rateLimitedUntil: pausedUntil > now ? pausedUntil : null,
    };
  }

  function notify() {
    if (typeof onStateChange === 'function') onStateChange(getState());
  }

  function detach(entry) {
    if (entry.signal && entry.onAbort) {
      entry.signal.removeEventListener('abort', entry.onAbort);
      entry.onAbort = null;
    }
  }

  function pump() {
    if (queue.length === 0 && timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (running || queue.length === 0) return;
    const now = Date.now();
    const at = nextAvailableAt(now);
    if (at > now) {
      if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          pump();
        }, at - now);
        notify();
      }
      return;
    }
    const entry = queue.shift();
    running = true;
    startedAt.push(now);
    notify();
    execute(entry);
  }

  function retryAfterMs(error) {
    const value = Number(error.retryAfterMs);
    return Number.isFinite(value) && value > 0 ? value : retryAfterDefaultMs;
  }

  async function execute(entry) {
    let result;
    try {
      result = await entry.task(entry.signal);
    } catch (error) {
      running = false;
      const aborted = entry.signal ? entry.signal.aborted : false;
      if (isRateLimitError(error)) {
        pausedUntil = Math.max(pausedUntil, Date.now() + retryAfterMs(error));
        if (!aborted && entry.rateLimitRetries < maxRateLimitRetries) {
          entry.rateLimitRetries += 1;
          queue.unshift(entry);
          notify();
          pump();
          return;
        }
      }
      detach(entry);
      entry.reject(aborted ? createAbortError() : error);
      notify();
      pump();
      return;
    }
    running = false;
    detach(entry);
    if (entry.signal && entry.signal.aborted) {
      entry.reject(createAbortError());
    } else {
      entry.resolve(result);
    }
    pump();
  }

  function run(task, { signal = null } = {}) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        reject(createAbortError());
        return;
      }
      const entry = { task, signal, resolve, reject, rateLimitRetries: 0, onAbort: null };
      if (signal) {
        entry.onAbort = () => {
          const index = queue.indexOf(entry);
          if (index >= 0) {
            queue.splice(index, 1);
            detach(entry);
            reject(createAbortError());
            pump();
          }
        };
        signal.addEventListener('abort', entry.onAbort);
      }
      queue.push(entry);
      pump();
    });
  }

  return { getState, run };
}

module.exports = { createAbortError, createReadScheduler, isAbortError, isRateLimitError };
