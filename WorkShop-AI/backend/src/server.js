const dns = require('node:dns');
dns.setDefaultResultOrder('ipv4first');
const { app } = require('./app');
const { initializeAiV3 } = require('./ai-v3');
const { closePool } = require('./config/database');
const { getFieldEncryptionConfig, serverConfig } = require('./config/env');
const { attachRealtime, closeRealtime } = require('./realtime/realtime.server');
const { startNotificationJobs, stopNotificationJobs } = require('./jobs/notification-reminders');
const { startReviewAnalysisWorker, stopReviewAnalysisWorker } = require('./jobs/review-analysis');
const { startPushWorker, stopPushWorker } = require('./jobs/push-notifications');

let server;
let shuttingDown = false;

async function start() {
  // Fail before listening if sensitive-field encryption is not configured, so a
  // missing key never surfaces later as a failed write or read.
  getFieldEncryptionConfig();

  // A controlled error_code keeps the rest of the API running with AI V3
  // unavailable. An unexpected rejection stops startup before listen.
  const aiV3 = await initializeAiV3();
  if (aiV3.error_code) {
    console.warn(`AI V3 is unavailable (${aiV3.error_code}); other API routes will still start.`);
  }
  if (shuttingDown) return;

  server = app.listen(serverConfig.port, () => {
    console.log(`WorkShop AI API listening on port ${serverConfig.port}`);
    startNotificationJobs();
    startReviewAnalysisWorker();
    startPushWorker();
  });
  attachRealtime(server);
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received; shutting down.`);
  stopNotificationJobs();

  try {
    await stopReviewAnalysisWorker();
    await stopPushWorker();
    // Closing the realtime server disconnects its clients and closes the HTTP
    // server it is attached to, so the HTTP server is not closed separately.
    await closeRealtime();
    await closePool();
    process.exit(0);
  } catch (error) {
    console.error('Shutdown failed', error);
    process.exit(1);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start().catch(async (error) => {
  console.error('Startup failed', error);
  await closePool().catch(() => {});
  process.exit(1);
});
