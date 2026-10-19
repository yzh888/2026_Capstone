const { getPool } = require('../config/database');
const { isPushEnabled } = require('../config/env');

function queryable(client) {
  return client || getPool();
}

function mapFavorite(row) {
  return {
    id: row.id,
    providerId: row.provider_id,
    createdAt: row.created_at,
    provider: row.business_name
      ? {
        businessName: row.business_name,
        verificationStatus: row.verification_status,
        ratingAverage: Number(row.rating_average),
        ratingCount: row.rating_count,
        isPubliclySelectable: row.is_publicly_selectable,
      }
      : undefined,
  };
}

function mapConversation(row) {
  if (!row) return null;
  return {
    id: row.id,
    customerId: row.customer_id,
    customerDisplayName: row.customer_display_name,
    providerId: row.provider_id,
    serviceRequestId: row.service_request_id,
    bookingId: row.booking_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMessage(row) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    body: row.body,
    sentAt: row.sent_at,
    readAt: row.read_at,
  };
}

// Full review shape: only for participants/admins (create response,
// GET /bookings/:bookingId/reviews).
function mapReview(row) {
  return {
    id: row.id,
    bookingId: row.booking_id,
    customerId: row.customer_id,
    providerId: row.provider_id,
    overallRating: row.overall_rating,
    serviceQualityRating: row.service_quality_rating,
    communicationRating: row.communication_rating,
    priceSatisfactionRating: row.price_satisfaction_rating,
    punctualityRating: row.punctuality_rating,
    reviewText: row.review_text,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Public review shape: GET /providers/:providerId/reviews is anonymous, so it
// must not expose who wrote the review or which booking it belongs to.
function mapPublicReview(row) {
  return {
    id: row.id,
    providerId: row.provider_id,
    overallRating: row.overall_rating,
    serviceQualityRating: row.service_quality_rating,
    communicationRating: row.communication_rating,
    priceSatisfactionRating: row.price_satisfaction_rating,
    punctualityRating: row.punctuality_rating,
    reviewText: row.review_text,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPayment(row) {
  return {
    id: row.id,
    bookingId: row.booking_id,
    payerId: row.payer_id,
    processor: row.processor,
    externalPaymentId: row.external_payment_id,
    amountMinor: Number(row.amount_minor),
    currency: row.currency,
    status: row.status,
    paidAt: row.paid_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapNotification(row) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    metadata: row.metadata,
    dedupeKey: row.dedupe_key,
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

async function createFavorite(customerId, providerId, client) {
  const result = await queryable(client).query(
    `INSERT INTO favorites (customer_id, provider_id) VALUES ($1, $2) RETURNING *`,
    [customerId, providerId],
  );
  return mapFavorite(result.rows[0]);
}

async function listFavorites(customerId, { page, limit }, client) {
  const result = await queryable(client).query(
    `
      SELECT
        favorites.*,
        CASE
          WHEN approved.submission_id IS NOT NULL
            THEN approved.business_name
          ELSE providers.business_name
        END AS business_name,
        providers.verification_status,
        providers.rating_average,
        providers.rating_count,
        (
          providers.operational_status = 'active'
          AND providers.verification_status NOT IN ('rejected', 'suspended')
          AND EXISTS (
            SELECT 1
            FROM users owner
            WHERE owner.id = providers.user_id
              AND owner.account_status = 'active'
              AND EXISTS (
                SELECT 1
                FROM user_roles ur
                JOIN roles r ON r.id = ur.role_id
                WHERE ur.user_id = owner.id
                  AND r.code = 'provider'
              )
          )
        ) AS is_publicly_selectable,
        COUNT(*) OVER()::INTEGER AS total_count
      FROM favorites
      JOIN providers
        ON providers.id = favorites.provider_id
      LEFT JOIN LATERAL (
        SELECT
          snapshot.submission_id,
          snapshot.business_name
        FROM provider_verification_submissions submission
        JOIN provider_verification_snapshots snapshot
          ON snapshot.submission_id = submission.id
        WHERE submission.provider_id = providers.id
          AND submission.status = 'verified'
        ORDER BY submission.submitted_at DESC, submission.id DESC
        LIMIT 1
      ) approved ON TRUE
      WHERE favorites.customer_id = $1
      ORDER BY favorites.created_at DESC, favorites.id
      LIMIT $2 OFFSET $3
    `,
    [customerId, limit, (page - 1) * limit],
  );

  return {
    items: result.rows.map(mapFavorite),
    total: result.rows[0]?.total_count || 0,
  };
}

async function deleteFavorite(customerId, providerId, client) {
  const result = await queryable(client).query(
    'DELETE FROM favorites WHERE customer_id = $1 AND provider_id = $2 RETURNING id',
    [customerId, providerId],
  );
  return result.rowCount > 0;
}

async function createConversation(customerId, conversation, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO conversations (customer_id, provider_id, service_request_id, booking_id)
      VALUES ($1, $2, $3, $4)
      RETURNING *
    `,
    [
      customerId,
      conversation.providerId,
      conversation.serviceRequestId ?? null,
      conversation.bookingId ?? null,
    ],
  );
  return mapConversation(result.rows[0]);
}

async function findOrCreateRequestConversation(
  customerId,
  conversation,
  client,
) {
  const database = queryable(client);

  const inserted = await database.query(
    `
      INSERT INTO conversations (
        customer_id,
        provider_id,
        service_request_id,
        booking_id
      )
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (service_request_id, provider_id)
        WHERE service_request_id IS NOT NULL
      DO NOTHING
      RETURNING *
    `,
    [
      customerId,
      conversation.providerId,
      conversation.serviceRequestId,
      conversation.bookingId ?? null,
    ],
  );

  if (inserted.rowCount > 0) {
    return {
      conversation: mapConversation(inserted.rows[0]),
      created: true,
    };
  }

  const existing = await database.query(
    `
      SELECT *
      FROM conversations
      WHERE service_request_id = $1
        AND provider_id = $2
      LIMIT 1
    `,
    [
      conversation.serviceRequestId,
      conversation.providerId,
    ],
  );

  return {
    conversation: mapConversation(existing.rows[0]),
    created: false,
  };
}

async function findConversationById(id, client) {
  const result = await queryable(client).query('SELECT * FROM conversations WHERE id = $1', [id]);
  return mapConversation(result.rows[0]);
}

// The ORDER BY text is taken from this map, never from request input.
// "created" is a stable order for clients that read every page in sequence:
// updated_at changes whenever a message is saved, created_at does not.
const conversationOrderings = {
  recent: 'conversations.updated_at DESC, conversations.id DESC',
  created: 'conversations.created_at ASC, conversations.id ASC',
};

async function listConversations(scope, { page, limit, sort = 'recent' }, client) {
  const orderBy = conversationOrderings[sort];
  if (!orderBy) {
    throw new Error(`Unsupported conversation sort: ${sort}`);
  }
  const participantConditions = [];
  const values = [];
  if (scope.customerId) {
    values.push(scope.customerId);
    participantConditions.push(`conversations.customer_id = $${values.length}`);
  }

  if (scope.providerId) {
    values.push(scope.providerId);
    participantConditions.push(`conversations.provider_id = $${values.length}`);
  }
  values.push(limit, (page - 1) * limit);
  const result = await queryable(client).query(
    `
      SELECT
        conversations.*,
        customer.display_name AS customer_display_name,
        COUNT(*) OVER()::INTEGER AS total_count
      FROM conversations
      JOIN users AS customer
        ON customer.id = conversations.customer_id
      WHERE ${participantConditions.join(' OR ')}
      ORDER BY ${orderBy}
      LIMIT $${values.length - 1} OFFSET $${values.length}
    `,
    values,
  );
  return {
    items: result.rows.map(mapConversation),
    total: result.rows[0]?.total_count || 0,
  };
}

async function createMessage(conversationId, senderId, body, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO messages (conversation_id, sender_id, body)
      VALUES ($1, $2, $3)
      RETURNING *
    `,
    [conversationId, senderId, body],
  );
  await queryable(client).query(
    'UPDATE conversations SET updated_at = NOW() WHERE id = $1',
    [conversationId],
  );
  return mapMessage(result.rows[0]);
}

async function listMessages(conversationId, { page, limit }, client) {
  const result = await queryable(client).query(
    `
      SELECT *, COUNT(*) OVER()::INTEGER AS total_count
      FROM messages
      WHERE conversation_id = $1
      ORDER BY sent_at ASC, id ASC
      LIMIT $2 OFFSET $3
    `,
    [conversationId, limit, (page - 1) * limit],
  );
  return {
    items: result.rows.map(mapMessage),
    total: result.rows[0]?.total_count || 0,
  };
}

async function createReview(booking, review, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO reviews
        (booking_id, customer_id, provider_id, overall_rating, review_text,
         service_quality_rating, communication_rating, price_satisfaction_rating,
         punctuality_rating)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *
    `,
    [
      booking.id,
      booking.customerId,
      booking.providerId,
      review.overallRating,
      review.reviewText ?? null,
      review.serviceQualityRating,
      review.communicationRating,
      review.priceSatisfactionRating,
      review.punctualityRating,
    ],
  );
  return mapReview(result.rows[0]);
}

// Public list. The total comes from its own COUNT query: with COUNT(*) OVER()
// a page past the end returns no rows, so the total read from rows[0] fell
// back to 0 and totalPages became 0 as well.
async function listProviderReviews(providerId, { page, limit }, client) {
  const database = queryable(client);
  const [countResult, pageResult] = await Promise.all([
    database.query(
      'SELECT COUNT(*)::INTEGER AS total_count FROM reviews WHERE provider_id = $1',
      [providerId],
    ),
    database.query(
      `
        SELECT *
        FROM reviews
        WHERE provider_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT $2 OFFSET $3
      `,
      [providerId, limit, (page - 1) * limit],
    ),
  ]);
  return {
    items: pageResult.rows.map(mapPublicReview),
    total: countResult.rows[0].total_count,
  };
}

async function findReviewByBookingId(bookingId, client) {
  const result = await queryable(client).query(
    'SELECT * FROM reviews WHERE booking_id = $1',
    [bookingId],
  );
  return result.rows[0] ? mapReview(result.rows[0]) : null;
}

// Two decimals for averages; NULL (no reviews) stays null instead of 0.
function roundAverage(value) {
  return value === null || value === undefined ? null : Math.round(Number(value) * 100) / 100;
}

async function getProviderRatingSummary(providerId, client) {
  const result = await queryable(client).query(
    `
      SELECT
        COUNT(*)::INTEGER                     AS review_count,
        AVG(overall_rating)                   AS overall_avg,
        AVG(service_quality_rating)           AS service_quality_avg,
        AVG(communication_rating)             AS communication_avg,
        AVG(price_satisfaction_rating)        AS price_satisfaction_avg,
        AVG(punctuality_rating)               AS punctuality_avg,
        COUNT(*) FILTER (WHERE overall_rating = 5)::INTEGER AS stars_5,
        COUNT(*) FILTER (WHERE overall_rating = 4)::INTEGER AS stars_4,
        COUNT(*) FILTER (WHERE overall_rating = 3)::INTEGER AS stars_3,
        COUNT(*) FILTER (WHERE overall_rating = 2)::INTEGER AS stars_2,
        COUNT(*) FILTER (WHERE overall_rating = 1)::INTEGER AS stars_1,
        MAX(created_at)                       AS last_reviewed_at
      FROM reviews
      WHERE provider_id = $1
    `,
    [providerId],
  );
  const row = result.rows[0];
  return {
    providerId,
    reviewCount: row.review_count,
    averages: {
      overall: roundAverage(row.overall_avg),
      serviceQuality: roundAverage(row.service_quality_avg),
      communication: roundAverage(row.communication_avg),
      priceSatisfaction: roundAverage(row.price_satisfaction_avg),
      punctuality: roundAverage(row.punctuality_avg),
    },
    distribution: {
      5: row.stars_5,
      4: row.stars_4,
      3: row.stars_3,
      2: row.stars_2,
      1: row.stars_1,
    },
    lastReviewedAt: row.last_reviewed_at,
  };
}

async function createMockPayment(booking, payerId, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO payments (booking_id, payer_id, processor, amount_minor, currency, status)
      VALUES ($1, $2, 'workshop_ai_mock', $3, $4, 'pending')
      RETURNING *
    `,
    [booking.id, payerId, booking.agreedPriceMinor, booking.currency],
  );
  return mapPayment(result.rows[0]);
}

async function markMockPaymentSucceeded(paymentId, payerId, client) {
  const result = await queryable(client).query(
    `
      UPDATE payments p
      SET status = 'succeeded', paid_at = NOW()
      FROM bookings b
      JOIN providers pr ON pr.id = b.provider_id
      WHERE p.id = $1
        AND p.payer_id = $2
        AND p.booking_id = b.id
        AND p.status IN ('pending', 'authorized')
        -- The mock confirm endpoint must never mark a real (Stripe) payment
        -- as paid; those follow the Stripe PaymentIntent instead.
        AND p.processor = 'workshop_ai_mock'
      RETURNING p.*, b.customer_id AS booking_customer_id, pr.user_id AS provider_user_id
    `,
    [paymentId, payerId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    payment: mapPayment(row),
    customerUserId: row.booking_customer_id,
    providerUserId: row.provider_user_id,
  };
}

async function listPayments(filters, scope, client) {
  const values = [];
  const conditions = [];
  if (!scope.admin) {
    const participantConditions = [];
    if (scope.userId) {
      values.push(scope.userId);
      participantConditions.push(`payments.payer_id = $${values.length}`);
    }
    if (scope.providerId) {
      values.push(scope.providerId);
      participantConditions.push(`bookings.provider_id = $${values.length}`);
    }
    conditions.push(`(${participantConditions.join(' OR ')})`);
  }
  if (filters.status) {
    values.push(filters.status);
    conditions.push(`payments.status = $${values.length}`);
  }
  values.push(filters.limit, (filters.page - 1) * filters.limit);
  const result = await queryable(client).query(
    `
      SELECT payments.*, COUNT(*) OVER()::INTEGER AS total_count
      FROM payments
      JOIN bookings ON bookings.id = payments.booking_id
      ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
      ORDER BY payments.created_at DESC, payments.id DESC
      LIMIT $${values.length - 1} OFFSET $${values.length}
    `,
    values,
  );
  return {
    items: result.rows.map(mapPayment),
    total: result.rows[0]?.total_count || 0,
  };
}

// The push tasks are written by the same statement as the notification, so
// they commit or roll back together with the caller's transaction.
async function createNotification(userId, notification, client) {
  const result = await queryable(client).query(
    `
      WITH inserted AS (
        INSERT INTO notifications (user_id, type, title, body, metadata, dedupe_key)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
        RETURNING *
      ),
      queued AS (
        INSERT INTO push_deliveries (notification_id, device_id, user_id)
        SELECT inserted.id, push_devices.id, inserted.user_id
        FROM inserted
        JOIN push_devices
          ON push_devices.user_id = inserted.user_id
         AND push_devices.disabled_at IS NULL
        WHERE $7::boolean
        ON CONFLICT (notification_id, device_id) DO NOTHING
      )
      SELECT * FROM inserted
    `,
    [
      userId,
      notification.type,
      notification.title,
      notification.body,
      notification.metadata || null,
      notification.dedupeKey || null,
      isPushEnabled(),
    ],
  );
  // Duplicate (same user + dedupe_key) -> nothing inserted.
  if (!result.rows[0]) return null;
  return mapNotification(result.rows[0]);
}

async function listNotifications(userId, filters, client) {
  const values = [userId];
  const conditions = ['user_id = $1'];
  if (filters.unread === true) conditions.push('read_at IS NULL');
  if (filters.unread === false) conditions.push('read_at IS NOT NULL');
  values.push(filters.limit, (filters.page - 1) * filters.limit);
  const result = await queryable(client).query(
    `
      SELECT *, COUNT(*) OVER()::INTEGER AS total_count
      FROM notifications
      WHERE ${conditions.join(' AND ')}
      ORDER BY created_at DESC, id DESC
      LIMIT $${values.length - 1} OFFSET $${values.length}
    `,
    values,
  );
  return {
    items: result.rows.map(mapNotification),
    total: result.rows[0]?.total_count || 0,
  };
}

async function markNotificationRead(id, userId, client) {
  const result = await queryable(client).query(
    `
      UPDATE notifications
      SET read_at = COALESCE(read_at, NOW())
      WHERE id = $1 AND user_id = $2
      RETURNING *
    `,
    [id, userId],
  );
  return result.rowCount ? mapNotification(result.rows[0]) : null;
}

async function createInteraction(interaction, client) {
  await queryable(client).query(
    `
      INSERT INTO user_interactions
        (user_id, interaction_type, provider_id, service_id, category_id, request_id, metadata)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `,
    [
      interaction.userId ?? null,
      interaction.type,
      interaction.providerId ?? null,
      interaction.serviceId ?? null,
      interaction.categoryId ?? null,
      interaction.requestId ?? null,
      interaction.metadata || null,
    ],
  );
}

module.exports = {
  createConversation,
  findOrCreateRequestConversation,
  createFavorite,
  createInteraction,
  createMessage,
  createMockPayment,
  markMockPaymentSucceeded,
  createNotification,
  createReview,
  deleteFavorite,
  findConversationById,
  findReviewByBookingId,
  getProviderRatingSummary,
  listConversations,
  listFavorites,
  listMessages,
  listNotifications,
  listPayments,
  listProviderReviews,
  markNotificationRead,
};