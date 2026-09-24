const { isAbortError } = require('./readScheduler');

function createSyncLoop({
  runPass,
  classifyError,
  intervalMs,
  batchDelayMs,
  retryDelaysMs,
  onChange,
}) {
  let status = 'idle';
  let total = null;
  let lastError = null;
  let lastReason = null;
  let resumeAt = null;
  let running = false;
  let pending = false;
  let stopped = false;
  let active = true;
  let attempt = 0;
  let timer = null;

  function clearTimer() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function setStatus(nextStatus, extra = {}) {
    status = nextStatus;
    if ('total' in extra) total = extra.total;
    lastError = 'error' in extra ? extra.error : null;
    lastReason = 'reason' in extra && extra.reason ? extra.reason : null;
    resumeAt = 'resumeAt' in extra ? extra.resumeAt : null;
    onChange();
  }

  function schedule(delayMs) {
    clearTimer();
    if (stopped || !active) return;
    timer = setTimeout(() => {
      timer = null;
      start();
    }, Math.max(0, delayMs));
  }

  function start() {
    if (stopped || running) return;
    clearTimer();
    pending = false;
    running = true;
    setStatus('syncing', { total, resumeAt: null });
    Promise.resolve()
      .then(() => runPass())
      .then(handleResult, handleError);
  }

  function handleResult(result) {
    running = false;
    attempt = 0;
    if (stopped) return;
    setStatus(result.status, { total: result.total, reason: result.reason });
    if (pending && active) {
      pending = false;
      start();
      return;
    }
    schedule(result.status === 'incomplete' ? batchDelayMs : intervalMs);
  }

  function handleError(error) {
    running = false;
    if (stopped || isAbortError(error)) return;
    const outcome = classifyError(error) || { status: 'error' };
    if (outcome.terminal) {
      stopped = true;
      return;
    }
    if (outcome.status === 'unavailable') {
      stopped = true;
      pending = false;
      setStatus('unavailable', { error: describeError(error) });
      return;
    }
    if (outcome.status === 'paused') {
      const delay = outcome.delayMs;
      setStatus('paused', { error: describeError(error), resumeAt: Date.now() + delay });
      schedule(delay);
      return;
    }
    attempt += 1;
    const delay = retryDelaysMs[Math.min(attempt, retryDelaysMs.length) - 1];
    setStatus('error', { error: describeError(error) });
    if (pending) {
      pending = false;
    }
    schedule(delay);
  }

  function describeError(error) {
    return {
      code: error && error.code ? String(error.code) : 'READ_FAILED',
      status: error && Number.isInteger(error.status) ? error.status : null,
      message: error && error.message ? String(error.message) : 'The read failed.',
    };
  }

  function request() {
    if (stopped) return;
    if (running) {
      pending = true;
      return;
    }
    start();
  }

  function setActive(nextActive) {
    active = Boolean(nextActive);
    if (!active) {
      clearTimer();
      return;
    }
    request();
  }

  function markUnavailable(error) {
    stopped = true;
    pending = false;
    clearTimer();
    setStatus('unavailable', { error: describeError(error) });
  }

  function stop() {
    stopped = true;
    pending = false;
    clearTimer();
  }

  function getState() {
    return { status, total, error: lastError ? { ...lastError } : null, reason: lastReason, resumeAt, running };
  }

  return { getState, markUnavailable, request, setActive, stop };
}

module.exports = { createSyncLoop };
