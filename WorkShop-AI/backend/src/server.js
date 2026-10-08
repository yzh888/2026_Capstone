const dns = require('node:dns');
dns.setDefaultResultOrder('ipv4first');
const { app } = require('./app');
const { closePool } = require('./config/database');
const { serverConfig } = require('./config/env');
const { attachRealtime, closeRealtime } = require('./realtime/realtime.server');
const { startNotificationJobs, stopNotificationJobs } = require('./jobs/notification-reminders');
const { startReviewAnalysisWorker, stopReviewAnalysisWorker } = require('./jobs/review-analysis');

const server = app.listen(serverConfig.port, () => {
  console.log(`WorkShop AI API listening on port ${serverConfig.port}`);
  startNotificationJobs();
  startReviewAnalysisWorker();
});
attachRealtime(server);

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received; shutting down.`);
  stopNotificationJobs();

  try {
    await stopReviewAnalysisWorker();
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