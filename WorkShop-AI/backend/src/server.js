const dns = require('node:dns');
dns.setDefaultResultOrder('ipv4first');
const { app } = require('./app');
const { closePool } = require('./config/database');
const { serverConfig } = require('./config/env');
const { startNotificationJobs, stopNotificationJobs } = require('./jobs/notification-reminders');

const server = app.listen(serverConfig.port, () => {
  console.log(`WorkShop AI API listening on port ${serverConfig.port}`);
  startNotificationJobs();
});

async function shutdown(signal) {
  console.log(`${signal} received; shutting down.`);
  stopNotificationJobs();

  server.close(async () => {
    try {
      await closePool();
      process.exit(0);
    } catch (error) {
      console.error('Shutdown failed', error);
      process.exit(1);
    }
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));