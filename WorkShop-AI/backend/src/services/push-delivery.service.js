const pushRepository = require('../repositories/push.repository');
const { buildPushMessage } = require('./push-content.service');

const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;

// Expo error codes: https://docs.expo.dev/push-notifications/sending-notifications/#individual-errors
const DEVICE_GONE_ERROR = 'DeviceNotRegistered';
const TEMPORARY_EXPO_ERRORS = new Set(['MessageRateExceeded']);

function retryDelayMs(attemptCount, baseMs) {
  return Math.min(baseMs * 2 ** Math.max(attemptCount - 1, 0), MAX_RETRY_DELAY_MS);
}

// Only a known, short code is stored or logged, never Expo's message text.
function expoErrorCode(details) {
  const code = details?.error;
  return typeof code === 'string' && /^[A-Za-z]{1,50}$/.test(code) ? code : 'UnknownExpoError';
}

async function retryOrFail(delivery, errorCode, config) {
  if (delivery.attemptCount >= config.maxAttempts) {
    await pushRepository.failDelivery(delivery.id, delivery.claimToken, errorCode);
    return 'failed';
  }
  const delay = retryDelayMs(delivery.attemptCount, config.retryBaseMs);
  await pushRepository.scheduleResend(delivery.id, delivery.claimToken, errorCode, delay);
  return 'retry';
}

// Each step only continues when the previous one still applied: a stale
// claim, or a device registered again since this push, is left alone.
async function handleDeviceGone(delivery) {
  const failed = await pushRepository.failDelivery(delivery.id, delivery.claimToken, DEVICE_GONE_ERROR);
  if (!failed) return 'stale';
  const disabled = await pushRepository.disableUnregisteredDevice(delivery.deviceId, delivery.registrationVersion);
  return disabled ? 'device_removed' : 'failed';
}

async function handleTicket(delivery, ticket, config) {
  if (ticket?.status === 'ok' && typeof ticket.id === 'string' && ticket.id.length <= 100) {
    await pushRepository.markTicketed(
      delivery.id,
      delivery.claimToken,
      ticket.id,
      delivery.registrationVersion,
      config.receiptDelayMs,
    );
    return 'ticketed';
  }
  if (ticket?.status !== 'error') {
    return retryOrFail(delivery, 'PUSH_TICKET_INVALID', config);
  }

  const code = expoErrorCode(ticket.details);
  if (code === DEVICE_GONE_ERROR) return handleDeviceGone(delivery);
  if (TEMPORARY_EXPO_ERRORS.has(code)) return retryOrFail(delivery, code, config);
  await pushRepository.failDelivery(delivery.id, delivery.claimToken, code);
  return 'failed';
}

// Sends every claimed delivery in one Expo request (batch size is at most 100).
async function sendClaimedDeliveries(deliveries, { pushClient, config, signal }) {
  if (deliveries.length === 0) return [];

  const messages = deliveries.map((delivery) => buildPushMessage(delivery.pushToken, delivery.notification));
  let tickets;
  try {
    tickets = await pushClient.send(messages, { signal });
  } catch (error) {
    if (error.code === 'PUSH_CANCELLED') {
      await Promise.all(deliveries.map((delivery) => pushRepository.releaseDelivery(delivery.id, delivery.claimToken)));
      return deliveries.map(() => 'released');
    }
    const code = error.code || 'PUSH_UNEXPECTED_ERROR';
    return Promise.all(
      deliveries.map(async (delivery) => {
        if (error.retryable) return retryOrFail(delivery, code, config);
        await pushRepository.failDelivery(delivery.id, delivery.claimToken, code);
        return 'failed';
      }),
    );
  }

  return Promise.all(deliveries.map((delivery, index) => handleTicket(delivery, tickets[index], config)));
}

async function handleReceipt(delivery, receipt, config) {
  if (!receipt) {
    if (delivery.receiptAttemptCount >= config.maxReceiptAttempts) {
      await pushRepository.failDelivery(delivery.id, delivery.claimToken, 'RECEIPT_UNAVAILABLE');
      return 'failed';
    }
    await pushRepository.scheduleReceiptCheck(delivery.id, delivery.claimToken, config.receiptDelayMs);
    return 'receipt_pending';
  }
  // "ok" only means Apple or Google accepted the message, not that the phone
  // showed it.
  if (receipt.status === 'ok') {
    await pushRepository.markDelivered(delivery.id, delivery.claimToken);
    return 'delivered';
  }

  const code = expoErrorCode(receipt.details);
  if (code === DEVICE_GONE_ERROR) return handleDeviceGone(delivery);
  if (TEMPORARY_EXPO_ERRORS.has(code)) return retryOrFail(delivery, code, config);
  await pushRepository.failDelivery(delivery.id, delivery.claimToken, code);
  return 'failed';
}

async function checkClaimedReceipts(deliveries, { pushClient, config, signal }) {
  if (deliveries.length === 0) return [];

  let receipts;
  try {
    receipts = await pushClient.getReceipts(deliveries.map((delivery) => delivery.ticketId), { signal });
  } catch (error) {
    // Asking again later is always safe; the receipt attempt limit stops it.
    if (error.code === 'PUSH_CANCELLED') {
      await Promise.all(deliveries.map((delivery) => pushRepository.releaseDelivery(delivery.id, delivery.claimToken)));
      return deliveries.map(() => 'released');
    }
    return Promise.all(deliveries.map((delivery) => handleReceipt(delivery, null, config)));
  }

  return Promise.all(deliveries.map((delivery) => handleReceipt(delivery, receipts[delivery.ticketId], config)));
}

module.exports = { checkClaimedReceipts, retryDelayMs, sendClaimedDeliveries };
