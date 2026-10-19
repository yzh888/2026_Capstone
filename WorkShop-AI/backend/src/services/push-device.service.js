const { withTransaction } = require('../config/database');
const { isPushEnabled } = require('../config/env');
const pushRepository = require('../repositories/push.repository');
const { AppError } = require('../utils/app-error');

// Shows enough to tell devices apart without exposing the full token.
function maskPushToken(token) {
  const match = /^(Expo(?:nent)?PushToken)\[(.*)\]$/.exec(token || '');
  if (!match) return '***';
  return `${match[1]}[...${match[2].slice(-4)}]`;
}

function publicDevice(device) {
  return {
    installationId: device.installationId,
    platform: device.platform,
    pushTokenPreview: maskPushToken(device.pushToken),
    lastRegisteredAt: device.lastRegisteredAt,
    createdAt: device.createdAt,
  };
}

async function registerDevice(userId, installationId, { platform, pushToken }) {
  try {
    const { device, created } = await withTransaction(async (client) => {
      const movedDeviceIds = await pushRepository.disableOtherDevicesWithToken(pushToken, installationId, client);
      await pushRepository.cancelPendingDeliveriesForDevices(movedDeviceIds, 'DEVICE_DISABLED', null, client);

      const result = await pushRepository.upsertDevice({ userId, installationId, platform, pushToken }, client);
      // A phone that switched accounts must not receive the previous
      // account's waiting notifications.
      await pushRepository.cancelPendingDeliveriesForDevices([result.device.id], 'DEVICE_REASSIGNED', userId, client);
      return result;
    });
    return { created, device: publicDevice(device), pushEnabled: isPushEnabled() };
  } catch (error) {
    // Two installations registering the same token at the same moment.
    if (error.code === '23505') {
      throw new AppError(409, 'PUSH_DEVICE_CONFLICT', 'This push token is being registered by another device. Try again.');
    }
    throw error;
  }
}

// Idempotent: unknown, already removed or another user's installation all
// return the same result, so nothing about other accounts is revealed.
async function unregisterDevice(userId, installationId) {
  await withTransaction(async (client) => {
    const deviceId = await pushRepository.disableDeviceForUser(userId, installationId, client);
    if (deviceId) {
      await pushRepository.cancelPendingDeliveriesForDevices([deviceId], 'DEVICE_DISABLED', null, client);
    }
  });
}

async function listDevices(userId) {
  const devices = await pushRepository.listActiveDevices(userId);
  return { devices: devices.map(publicDevice), pushEnabled: isPushEnabled() };
}

module.exports = { listDevices, maskPushToken, registerDevice, unregisterDevice };
