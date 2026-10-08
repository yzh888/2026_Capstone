const { getReviewAnalysisConfig, isReviewAnalysisEnabled } = require('../config/env');
const reviewAnalysisRepository = require('../repositories/review-analysis.repository');
const { requestReviewAnalysis } = require('../services/ai-review-client.service');
const { MAX_ATTEMPTS, processClaimedTask } = require('../services/review-analysis.service');

function createReviewAnalysisWorker({ config, analyze, logger = console }) {
  const callService =
    analyze ||
    ((payload, { signal }) =>
      requestReviewAnalysis(payload, {
        serviceUrl: config.serviceUrl,
        timeoutMs: config.timeoutMs,
        signal,
      }));

  let timer = null;
  let stopping = false;
  let currentRun = null;
  let controller = null;

  async function processBatch() {
    controller = new AbortController();
    try {
      await reviewAnalysisRepository.failExhaustedExpiredTasks(MAX_ATTEMPTS);
      const tasks = await reviewAnalysisRepository.claimDueTasks({
        limit: config.batchSize,
        leaseMs: config.leaseMs,
        maxAttempts: MAX_ATTEMPTS,
      });

      const settled = await Promise.allSettled(
        tasks.map((task) =>
          processClaimedTask(task, {
            analyze: callService,
            riskThreshold: config.riskThreshold,
            riskPolicyVersion: config.riskPolicyVersion,
            signal: controller.signal,
          }),
        ),
      );

      const outcomes = settled.map((entry) => {
        if (entry.status === 'fulfilled') return entry.value;
        logger.error('[review-analysis] task update failed:', entry.reason);
        return 'error';
      });
      return { claimed: tasks.length, outcomes };
    } catch (error) {
      logger.error('[review-analysis] run failed:', error);
      return { claimed: 0, outcomes: [], error };
    } finally {
      controller = null;
    }
  }

  // Only one batch runs at a time; a call while a batch is running joins it.
  function runOnce() {
    if (stopping) return Promise.resolve({ claimed: 0, outcomes: [] });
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

  // Stops new claims, cancels in-flight requests (their tasks are released back
  // to pending) and waits for the current batch, so the pool can close safely.
  async function stop() {
    stopping = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (controller) controller.abort();
    if (currentRun) await currentRun;
  }

  return {
    hasScheduledRun: () => timer !== null,
    runOnce,
    start,
    stop,
  };
}

let worker = null;

function startReviewAnalysisWorker() {
  if (!isReviewAnalysisEnabled() || worker) return worker;

  const config = getReviewAnalysisConfig();
  worker = createReviewAnalysisWorker({ config });
  worker.start();
  console.log(`[review-analysis] started, every ${config.pollIntervalMs / 1000} s`);
  return worker;
}

async function stopReviewAnalysisWorker() {
  if (!worker) return;
  const running = worker;
  worker = null;
  await running.stop();
}

module.exports = {
  createReviewAnalysisWorker,
  startReviewAnalysisWorker,
  stopReviewAnalysisWorker,
};
