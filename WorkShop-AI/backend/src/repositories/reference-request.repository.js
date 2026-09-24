const { getPool } = require('../config/database');

function queryable(client) {
  return client || getPool();
}

function mapReferenceRequest(row) {
  if (!row) return null;

  return {
    id: row.id,
    serviceRequestId: row.service_request_id,
    providerId: row.provider_id,
    requesterCustomerId: row.requester_customer_id,
    referenceCustomerId: row.reference_customer_id,
    referenceBookingId: row.reference_booking_id,
    requestMessage: row.request_message,
    responseText: row.response_text,
    status: row.status,
    decisionAt: row.decision_at,
    answeredAt: row.answered_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapReferenceCandidate(row) {
  if (!row) return null;

  return {
    referenceCustomerId: row.reference_customer_id,
    referenceBookingId: row.reference_booking_id,
  };
}

async function countReferenceRequestsForServiceRequest(
  serviceRequestId,
  client,
) {
  const result = await queryable(client).query(
    `
      SELECT COUNT(*)::INTEGER AS request_count
      FROM customer_reference_requests
      WHERE service_request_id = $1
    `,
    [serviceRequestId],
  );

  return result.rows[0].request_count;
}

async function findEligibleReferenceCustomer(
  providerId,
  requesterCustomerId,
  serviceRequestId,
  client,
) {
  const result = await queryable(client).query(
    `
      WITH eligible_bookings AS (
        SELECT
          bookings.id AS reference_booking_id,
          bookings.customer_id AS reference_customer_id,
          bookings.ends_at,
          ROW_NUMBER() OVER (
            PARTITION BY bookings.customer_id
            ORDER BY bookings.ends_at DESC, bookings.id DESC
          ) AS booking_rank
        FROM bookings
        JOIN users
          ON users.id = bookings.customer_id
        WHERE bookings.provider_id = $1
          AND bookings.status = 'completed'
          AND bookings.customer_id <> $2
          AND users.account_status = 'active'
      )
      SELECT
        eligible_bookings.reference_booking_id,
        eligible_bookings.reference_customer_id
      FROM eligible_bookings
      WHERE eligible_bookings.booking_rank = 1
        AND NOT EXISTS (
          SELECT 1
          FROM customer_reference_requests
          WHERE customer_reference_requests.service_request_id = $3
            AND customer_reference_requests.reference_customer_id =
              eligible_bookings.reference_customer_id
        )
      ORDER BY
        eligible_bookings.ends_at DESC,
        eligible_bookings.reference_booking_id DESC
      LIMIT 1
    `,
    [
      providerId,
      requesterCustomerId,
      serviceRequestId,
    ],
  );

  return mapReferenceCandidate(result.rows[0]);
}

async function createReferenceRequest(referenceRequest, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO customer_reference_requests (
        service_request_id,
        provider_id,
        requester_customer_id,
        reference_customer_id,
        reference_booking_id,
        request_message
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `,
    [
      referenceRequest.serviceRequestId,
      referenceRequest.providerId,
      referenceRequest.requesterCustomerId,
      referenceRequest.referenceCustomerId,
      referenceRequest.referenceBookingId,
      referenceRequest.requestMessage ?? null,
    ],
  );

  return mapReferenceRequest(result.rows[0]);
}

async function findReferenceRequestById(
  id,
  client,
  lock = false,
) {
  const result = await queryable(client).query(
    `
      SELECT *
      FROM customer_reference_requests
      WHERE id = $1
      ${lock ? 'FOR UPDATE' : ''}
    `,
    [id],
  );

  return mapReferenceRequest(result.rows[0]);
}

async function listReferenceRequests(
  userId,
  { scope, status, page, limit },
  client,
) {
  const values = [userId];
  const conditions = [];

  if (scope === 'sent') {
    conditions.push('requester_customer_id = $1');
  } else if (scope === 'received') {
    conditions.push('reference_customer_id = $1');
  } else {
    throw new TypeError(
      'Reference request scope must be sent or received.',
    );
  }

  if (status) {
    values.push(status);
    conditions.push(`status = $${values.length}`);
  }

  values.push(limit);
  const limitPosition = values.length;

  values.push((page - 1) * limit);
  const offsetPosition = values.length;

  const result = await queryable(client).query(
    `
      SELECT
        customer_reference_requests.*,
        COUNT(*) OVER()::INTEGER AS total_count
      FROM customer_reference_requests
      WHERE ${conditions.join(' AND ')}
      ORDER BY created_at DESC, id DESC
      LIMIT $${limitPosition}
      OFFSET $${offsetPosition}
    `,
    values,
  );

  return {
    items: result.rows.map(mapReferenceRequest),
    total: result.rows[0]?.total_count || 0,
  };
}

async function updateReferenceDecision(
  id,
  referenceCustomerId,
  decision,
  client,
) {
  const result = await queryable(client).query(
    `
      UPDATE customer_reference_requests
      SET
        status = $3,
        decision_at = NOW()
      WHERE id = $1
        AND reference_customer_id = $2
        AND status = 'pending'
      RETURNING *
    `,
    [
      id,
      referenceCustomerId,
      decision,
    ],
  );

  return mapReferenceRequest(result.rows[0]);
}

async function createReferenceResponse(
  id,
  referenceCustomerId,
  responseText,
  client,
) {
  const result = await queryable(client).query(
    `
      UPDATE customer_reference_requests
      SET
        status = 'answered',
        response_text = $3,
        answered_at = NOW()
      WHERE id = $1
        AND reference_customer_id = $2
        AND status = 'accepted'
      RETURNING *
    `,
    [
      id,
      referenceCustomerId,
      responseText,
    ],
  );

  return mapReferenceRequest(result.rows[0]);
}

module.exports = {
  countReferenceRequestsForServiceRequest,
  createReferenceRequest,
  createReferenceResponse,
  findEligibleReferenceCustomer,
  findReferenceRequestById,
  listReferenceRequests,
  updateReferenceDecision,
};