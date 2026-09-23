const { getPool } = require('../config/database');
const { createNotification, NOTIFICATION_TYPES } = require('../services/notification.service');

const DEFAULT_INTERVAL_MS = 15 * 60 * 1000;
const BOOKING_REMINDER_WINDOW_HOURS = 24;
const REVIEW_REMINDER_DELAY_HOURS = 24;
const REVIEW_REMINDER_MAX_AGE_DAYS = 14;

let timer = null;
let running = false;

/**
 * booking_reminder: bookings that start within the next 24h.
 * Sent once to customer and once to provider.
 * Dedupe key includes starts_at, so a rescheduled booking gets a fresh reminder.
 */
async function runBookingReminders(pool) {
    const { rows } = await pool.query(
        `
      SELECT b.id, b.starts_at, b.customer_id, pr.user_id AS provider_user_id
      FROM bookings b
      JOIN providers pr ON pr.id = b.provider_id
      WHERE b.status IN ('pending', 'confirmed')
        AND b.starts_at > NOW()
        AND b.starts_at <= NOW() + ($1 || ' hours')::INTERVAL
    `,
        [BOOKING_REMINDER_WINDOW_HOURS],
    );

    let sent = 0;
    for (const b of rows) {
        const dedupeKey = `booking_reminder:${b.id}:${new Date(b.starts_at).toISOString()}`;
        const payload = {
            startsAt: b.starts_at,
            metadata: { bookingId: b.id, startsAt: b.starts_at },
            dedupeKey,
        };
        const results = await Promise.all([
            createNotification(b.customer_id, NOTIFICATION_TYPES.BOOKING_REMINDER, payload),
            createNotification(b.provider_user_id, NOTIFICATION_TYPES.BOOKING_REMINDER, payload),
        ]);
        sent += results.filter(Boolean).length;
    }
    return sent;
}

/**
 * review_reminder: completed bookings, ended >= 24h ago, no review yet.
 * Sent once to the customer. Stops nagging after 14 days.
 */
async function runReviewReminders(pool) {
    const { rows } = await pool.query(
        `
      SELECT b.id, b.customer_id
      FROM bookings b
      WHERE b.status = 'completed'
        AND b.ends_at <= NOW() - ($1 || ' hours')::INTERVAL
        AND b.ends_at >= NOW() - ($2 || ' days')::INTERVAL
        AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.booking_id = b.id)
    `,
        [REVIEW_REMINDER_DELAY_HOURS, REVIEW_REMINDER_MAX_AGE_DAYS],
    );

    let sent = 0;
    for (const b of rows) {
        const created = await createNotification(b.customer_id, NOTIFICATION_TYPES.REVIEW_REMINDER, {
            metadata: { bookingId: b.id },
            dedupeKey: `review_reminder:${b.id}`,
        });
        if (created) sent += 1;
    }
    return sent;
}

/**
 * Cancellation handling: if a booking is cancelled after its reminder was sent,
 * mark that unread reminder as read so it disappears from the unread list.
 */
async function dismissStaleBookingReminders(pool) {
    const { rowCount } = await pool.query(
        `
      UPDATE notifications n
      SET read_at = NOW()
      FROM bookings b
      WHERE n.type = 'booking_reminder'
        AND n.read_at IS NULL
        AND (n.metadata ->> 'bookingId')::UUID = b.id
        AND b.status = 'cancelled'
    `,
    );
    return rowCount;
}

async function runOnce() {
    if (running) return;
    running = true;
    const pool = getPool();
    try {
        const bookings = await runBookingReminders(pool);
        const reviews = await runReviewReminders(pool);
        const dismissed = await dismissStaleBookingReminders(pool);
        if (bookings || reviews || dismissed) {
            console.log(
                `[notification-reminders] booking=${bookings} review=${reviews} dismissed=${dismissed}`,
            );
        }
    } catch (err) {
        console.error('[notification-reminders] run failed:', err);
    } finally {
        running = false;
    }
}

function startNotificationJobs({ intervalMs = DEFAULT_INTERVAL_MS, runImmediately = true } = {}) {
    if (timer) return;
    if (runImmediately) runOnce();
    timer = setInterval(runOnce, intervalMs);
    if (timer.unref) timer.unref(); // don't keep the process alive just for this
    console.log(`[notification-reminders] started, every ${intervalMs / 60000} min`);
}

function stopNotificationJobs() {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }
}

module.exports = { startNotificationJobs, stopNotificationJobs, runOnce };