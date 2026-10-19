const { getPushConfig, isPushEnabled } = require('../config/env');
const pushRepository = require('../repositories/push.repository');
const { createExpoPushClient } = require('../services/expo-push-client.service');
const { checkClaimedReceipts, sendClaimedDeliveries } = require('../services/push-delivery.service');

function countOutcomes(outcomes) {
  const counts = {};
  for (const outcome of outcomes) counts[outcome] = (counts[outcome] || 0) + 1;
  return counts;
}

function createPushWorker({ config, pushClient, logger = console }) {
  const client = pushClient || createExpoPushClient({ accessToken: config.accessToken, timeoutMs: config.timeoutMs });

  let timer = null;
  let stopping = false;
  let currentRun = null;
  let controller = null;

  async function processBatch() {
    controller = new AbortController();
    const options = { pushClient: client, config, signal: controller.signal };
    try {
      const cancelled = await pushRepository.cancelIneligibleDeliveries();
      const expired = await pushRepository.failExhaustedExpiredDeliveries(config);

      const sends = await pushRepository.claimDueSends({
        limit: config.batchSize,
        leaseMs: config.leaseMs,
        maxAttempts: config.maxAttempts,
      });
      const sendOutcomes = await sendClaimedDeliveries(sends, options);

      const receipts = await pushRepository.claimDueReceipts({
        limit: config.batchSize,
        leaseMs: config.leaseMs,
        maxReceiptAttempts: config.maxReceiptAttempts,
      });
      const receiptOutcomes = await checkClaimedReceipts(receipts, options);

      const summary = {
        cancelled,
        expired,
        sends: countOutcomes(sendOutcomes),
        receipts: countOutcomes(receiptOutcomes),
      };
      if (cancelled || expired || sends.length || receipts.length) {
        logger.log?.(`[push] ${JSON.stringify(summary)}`);
      }
      return summary;
    } catch (error) {
      // Message only: a database error never contains a push token here, but
      // the full error object can include query parameters.
      logger.error(`[push] run failed: ${error.code || error.message}`);
      return { error };
    } finally {
      controller = null;
    }
  }

  // Only one batch runs at a time; a call while a batch is running joins it.
  function runOnce() {
    if (stopping) return Promise.resolve({});
    if (!currentRun) {
      currentRun = processBatch().finally(() => {
        currentRun = null;
      });
    }
    return currentRun;
  }

  function scheduleNext() {
    if (stopping) return;
    timer = setTimeout(async () => {
      timer = null;
      await runOnce();
      scheduleNext();
    }, config.pollIntervalMs);
    if (timer.unref) timer.unref();
  }

  function start() {
    if (timer || stopping) return;
    scheduleNext();
  }

  // Cancels in-flight requests (their deliveries are released back) and waits
  // for the current batch, so the pool can close safely.
  async function stop() {
    stopping = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (controller) controller.abort();
    if (currentRun) await currentRun;
  }

  return { runOnce, start, stop };
}

let worker = null;

function startPushWorker() {
  if (!isPushEnabled() || worker) return worker;

  const config = getPushConfig();
  worker = createPushWorker({ config });
  worker.start();
  console.log(`[push] started, every ${config.pollIntervalMs / 1000} s`);
  return worker;
}

async function stopPushWorker() {
  if (!worker) return;
  const running = worker;
  worker = null;
  await running.stop();
}

module.exports = { createPushWorker, startPushWorker, stopPushWorker };
