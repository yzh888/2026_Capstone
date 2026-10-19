const { getPool } = require('../config/database');

function queryable(client) {
  return client || getPool();
}

function mapDevice(row) {
  return {
    id: row.id,
    userId: row.user_id,
    installationId: row.installation_id,
    platform: row.platform,
    pushToken: row.push_token,
    disabledAt: row.disabled_at,
    disabledReason: row.disabled_reason,
    registrationVersion: row.registration_version,
    lastRegisteredAt: row.last_registered_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapClaimedSend(row) {
  return {
    id: row.id,
    claimToken: row.claim_token,
    attemptCount: row.attempt_count,
    deviceId: row.device_id,
    registrationVersion: row.registration_version,
    pushToken: row.push_token,
    notification: {
      id: row.notification_id,
      type: row.notification_type,
      metadata: row.notification_metadata,
    },
  };
}

function mapClaimedReceipt(row) {
  return {
    id: row.id,
    claimToken: row.claim_token,
    attemptCount: row.attempt_count,
    receiptAttemptCount: row.receipt_attempt_count,
    ticketId: row.ticket_id,
    deviceId: row.device_id,
    registrationVersion: row.sent_registration_version,
  };
}

// ---------- devices ----------

async function findDeviceByInstallationId(installationId, client) {
  const result = await queryable(client).query(
    'SELECT * FROM push_devices WHERE installation_id = $1',
    [installationId],
  );
  return result.rows[0] ? mapDevice(result.rows[0]) : null;
}

// Another installation that still holds this token (for example after a
// reinstall) is switched off so one phone is not notified twice.
async function disableOtherDevicesWithToken(pushToken, installationId, client) {
  const result = await queryable(client).query(
    `
      UPDATE push_devices
      SET disabled_at = NOW(), disabled_reason = 'TOKEN_MOVED'
      WHERE push_token = $1
        AND installation_id <> $2
        AND disabled_at IS NULL
      RETURNING id
    `,
    [pushToken, installationId],
  );
  return result.rows.map((row) => row.id);
}

async function upsertDevice({ userId, installationId, platform, pushToken }, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO push_devices (user_id, installation_id, platform, push_token)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (installation_id) DO UPDATE
      SET user_id = EXCLUDED.user_id,
          platform = EXCLUDED.platform,
          push_token = EXCLUDED.push_token,
          disabled_at = NULL,
          disabled_reason = NULL,
          registration_version = push_devices.registration_version + 1,
          last_registered_at = NOW()
      RETURNING *, (xmax = 0) AS inserted
    `,
    [userId, installationId, platform, pushToken],
  );
  return { device: mapDevice(result.rows[0]), created: result.rows[0].inserted };
}

async function disableDeviceForUser(userId, installationId, client) {
  const result = await queryable(client).query(
    `
      UPDATE push_devices
      SET disabled_at = NOW(), disabled_reason = 'UNREGISTERED'
      WHERE installation_id = $1
        AND user_id = $2
        AND disabled_at IS NULL
      RETURNING id
    `,
    [installationId, userId],
  );
  return result.rows[0]?.id || null;
}

// Only switches the device off while it still has the registration the push
// was sent to; a later token update or account switch must not be undone.
// Its waiting tasks are cancelled in the same statement, so tasks of a newer
// registration can never be caught by this.
async function disableUnregisteredDevice(deviceId, registrationVersion, client) {
  const result = await queryable(client).query(
    `
      WITH disabled AS (
        UPDATE push_devices
        SET disabled_at = NOW(), disabled_reason = 'DEVICE_NOT_REGISTERED'
        WHERE id = $1
          AND disabled_at IS NULL
          AND registration_version = $2
        RETURNING id
      ),
      cancelled AS (
        UPDATE push_deliveries
        SET status = 'cancelled',
            last_error_code = 'DEVICE_DISABLED',
            finished_at = NOW()
        WHERE device_id IN (SELECT id FROM disabled)
          AND status = 'pending'
      )
      SELECT COUNT(*)::int AS disabled_count FROM disabled
    `,
    [deviceId, registrationVersion],
  );
  return result.rows[0].disabled_count === 1;
}

async function listActiveDevices(userId, client) {
  const result = await queryable(client).query(
    `
      SELECT * FROM push_devices
      WHERE user_id = $1 AND disabled_at IS NULL
      ORDER BY last_registered_at DESC, id
    `,
    [userId],
  );
  return result.rows.map(mapDevice);
}

// ---------- deliveries ----------

// Cancels waiting tasks on these devices. With keepUserId, tasks queued for
// that user are kept (used when the same account registers again).
async function cancelPendingDeliveriesForDevices(deviceIds, errorCode, keepUserId, client) {
  if (deviceIds.length === 0) return 0;
  const result = await queryable(client).query(
    `
      UPDATE push_deliveries
      SET status = 'cancelled',
          last_error_code = $2,
          finished_at = NOW()
      WHERE device_id = ANY($1::uuid[])
        AND status = 'pending'
        AND ($3::uuid IS NULL OR user_id <> $3::uuid)
    `,
    [deviceIds, errorCode, keepUserId || null],
  );
  return result.rowCount;
}

// Tasks that may no longer be sent: the device was switched off, moved to
// another account, or the user already read the notification in the app.
async function cancelIneligibleDeliveries(client) {
  const result = await queryable(client).query(
    `
      UPDATE push_deliveries delivery
      SET status = 'cancelled',
          last_error_code = CASE
            WHEN device.disabled_at IS NOT NULL THEN 'DEVICE_DISABLED'
            WHEN device.user_id <> delivery.user_id THEN 'DEVICE_REASSIGNED'
            ELSE 'NOTIFICATION_READ'
          END,
          claim_token = NULL,
          lease_expires_at = NULL,
          finished_at = NOW()
      FROM push_devices device, notifications notification
      WHERE device.id = delivery.device_id
        AND notification.id = delivery.notification_id
        AND (
          delivery.status = 'pending'
          OR (delivery.status = 'sending' AND delivery.lease_expires_at <= NOW())
        )
        AND (
          device.disabled_at IS NOT NULL
          OR device.user_id <> delivery.user_id
          OR notification.read_at IS NOT NULL
        )
    `,
  );
  return result.rowCount;
}

// A worker that crashed during the last allowed attempt leaves its lease
// behind; those rows are failed here so they cannot stay stuck.
async function failExhaustedExpiredDeliveries({ maxAttempts, maxReceiptAttempts }, client) {
  const result = await queryable(client).query(
    `
      UPDATE push_deliveries
      SET status = 'failed',
          last_error_code = CASE WHEN status = 'sending' THEN 'LEASE_EXPIRED' ELSE 'RECEIPT_UNAVAILABLE' END,
          claim_token = NULL,
          lease_expires_at = NULL,
          finished_at = NOW()
      WHERE lease_expires_at <= NOW()
        AND (
          (status = 'sending' AND attempt_count >= $1)
          OR (status = 'checking_receipt' AND receipt_attempt_count >= $2)
        )
    `,
    [maxAttempts, maxReceiptAttempts],
  );
  return result.rowCount;
}

// One statement, so the claim commits before any external call. SKIP LOCKED
// keeps concurrent workers from claiming the same row.
async function claimDueSends({ limit, leaseMs, maxAttempts }, client) {
  const result = await queryable(client).query(
    `
      WITH due AS (
        SELECT delivery.id
        FROM push_deliveries delivery
        JOIN push_devices device
          ON device.id = delivery.device_id
         AND device.user_id = delivery.user_id
         AND device.disabled_at IS NULL
        JOIN notifications notification
          ON notification.id = delivery.notification_id
         AND notification.read_at IS NULL
        WHERE delivery.attempt_count < $3
          AND (
            (delivery.status = 'pending' AND delivery.next_attempt_at <= NOW())
            OR (delivery.status = 'sending' AND delivery.lease_expires_at <= NOW())
          )
        ORDER BY delivery.next_attempt_at, delivery.id
        LIMIT $1
        FOR UPDATE OF delivery SKIP LOCKED
      )
      UPDATE push_deliveries delivery
      SET status = 'sending',
          claim_token = gen_random_uuid(),
          lease_expires_at = NOW() + ($2::int * INTERVAL '1 millisecond'),
          attempt_count = delivery.attempt_count + 1
      FROM due, push_devices device, notifications notification
      WHERE delivery.id = due.id
        AND device.id = delivery.device_id
        AND notification.id = delivery.notification_id
      RETURNING
        delivery.id,
        delivery.claim_token,
        delivery.attempt_count,
        delivery.device_id,
        device.registration_version,
        device.push_token,
        notification.id AS notification_id,
        notification.type AS notification_type,
        notification.metadata AS notification_metadata
    `,
    [limit, leaseMs, maxAttempts],
  );
  return result.rows.map(mapClaimedSend);
}

async function claimDueReceipts({ limit, leaseMs, maxReceiptAttempts }, client) {
  const result = await queryable(client).query(
    `
      WITH due AS (
        SELECT id
        FROM push_deliveries
        WHERE receipt_attempt_count < $3
          AND (
            (status = 'ticketed' AND next_attempt_at <= NOW())
            OR (status = 'checking_receipt' AND lease_expires_at <= NOW())
          )
        ORDER BY next_attempt_at, id
        LIMIT $1
        FOR UPDATE SKIP LOCKED
      )
      UPDATE push_deliveries delivery
      SET status = 'checking_receipt',
          claim_token = gen_random_uuid(),
          lease_expires_at = NOW() + ($2::int * INTERVAL '1 millisecond'),
          receipt_attempt_count = delivery.receipt_attempt_count + 1
      FROM due
      WHERE delivery.id = due.id
      RETURNING delivery.*
    `,
    [limit, leaseMs, maxReceiptAttempts],
  );
  return result.rows.map(mapClaimedReceipt);
}

// Every update below only applies while the row is still held under the same
// claim token, so a late result from an older attempt changes nothing.

// A new ticket starts its own receipt checks, so the counter is reset.
async function markTicketed(id, claimToken, ticketId, registrationVersion, receiptDelayMs, client) {
  const result = await queryable(client).query(
    `
      UPDATE push_deliveries
      SET status = 'ticketed',
          ticket_id = $3,
          sent_registration_version = $4,
          receipt_attempt_count = 0,
          ticketed_at = NOW(),
          next_attempt_at = NOW() + ($5::int * INTERVAL '1 millisecond'),
          last_error_code = NULL,
          claim_token = NULL,
          lease_expires_at = NULL
      WHERE id = $1 AND status = 'sending' AND claim_token = $2
    `,
    [id, claimToken, ticketId, registrationVersion, receiptDelayMs],
  );
  return result.rowCount === 1;
}

// Used for a failed send, and for a receipt that asks for the message to be
// sent again (status goes back to pending).
async function scheduleResend(id, claimToken, errorCode, delayMs, client) {
  const result = await queryable(client).query(
    `
      UPDATE push_deliveries
      SET status = 'pending',
          ticket_id = NULL,
          sent_registration_version = NULL,
          ticketed_at = NULL,
          next_attempt_at = NOW() + ($4::int * INTERVAL '1 millisecond'),
          last_error_code = $3,
          claim_token = NULL,
          lease_expires_at = NULL
      WHERE id = $1 AND status IN ('sending', 'checking_receipt') AND claim_token = $2
    `,
    [id, claimToken, errorCode, delayMs],
  );
  return result.rowCount === 1;
}

async function scheduleReceiptCheck(id, claimToken, delayMs, client) {
  const result = await queryable(client).query(
    `
      UPDATE push_deliveries
      SET status = 'ticketed',
          next_attempt_at = NOW() + ($3::int * INTERVAL '1 millisecond'),
          claim_token = NULL,
          lease_expires_at = NULL
      WHERE id = $1 AND status = 'checking_receipt' AND claim_token = $2
    `,
    [id, claimToken, delayMs],
  );
  return result.rowCount === 1;
}

async function markDelivered(id, claimToken, client) {
  const result = await queryable(client).query(
    `
      UPDATE push_deliveries
      SET status = 'delivered',
          last_error_code = NULL,
          claim_token = NULL,
          lease_expires_at = NULL,
          finished_at = NOW()
      WHERE id = $1 AND status = 'checking_receipt' AND claim_token = $2
    `,
    [id, claimToken],
  );
  return result.rowCount === 1;
}

async function failDelivery(id, claimToken, errorCode, client) {
  const result = await queryable(client).query(
    `
      UPDATE push_deliveries
      SET status = 'failed',
          last_error_code = $3,
          claim_token = NULL,
          lease_expires_at = NULL,
          finished_at = NOW()
      WHERE id = $1 AND status IN ('sending', 'checking_receipt') AND claim_token = $2
    `,
    [id, claimToken, errorCode],
  );
  return result.rowCount === 1;
}

// Shutdown cancelled the request, so the attempt is given back.
async function releaseDelivery(id, claimToken, client) {
  const result = await queryable(client).query(
    `
      UPDATE push_deliveries
      SET status = CASE WHEN status = 'sending' THEN 'pending' ELSE 'ticketed' END,
          next_attempt_at = NOW(),
          attempt_count = CASE WHEN status = 'sending' THEN GREATEST(attempt_count - 1, 0) ELSE attempt_count END,
          receipt_attempt_count = CASE
            WHEN status = 'checking_receipt' THEN GREATEST(receipt_attempt_count - 1, 0)
            ELSE receipt_attempt_count
          END,
          claim_token = NULL,
          lease_expires_at = NULL
      WHERE id = $1 AND status IN ('sending', 'checking_receipt') AND claim_token = $2
    `,
    [id, claimToken],
  );
  return result.rowCount === 1;
}

module.exports = {
  cancelIneligibleDeliveries,
  cancelPendingDeliveriesForDevices,
  claimDueReceipts,
  claimDueSends,
  disableDeviceForUser,
  disableOtherDevicesWithToken,
  disableUnregisteredDevice,
  failDelivery,
  failExhaustedExpiredDeliveries,
  findDeviceByInstallationId,
  listActiveDevices,
  markDelivered,
  markTicketed,
  releaseDelivery,
  scheduleReceiptCheck,
  scheduleResend,
  upsertDevice,
};
