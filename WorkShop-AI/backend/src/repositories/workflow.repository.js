const { getPool } = require('../config/database');

function queryable(client) {
  return client || getPool();
}

function mapServiceRequest(row) {
  if (!row) return null;
  return {
    id: row.id,
    customerId: row.customer_id,
    categoryId: row.category_id,
    locationId: row.location_id,
    providerId: row.provider_id ?? null,
    serviceId: row.service_id ?? null,
    submissionId: row.submission_id ?? null,
    rawQuery: row.raw_query,
    description: row.description,
    budgetMinMinor: row.budget_min_minor === null ? null : Number(row.budget_min_minor),
    budgetMaxMinor: row.budget_max_minor === null ? null : Number(row.budget_max_minor),
    currency: row.currency,
    preferredStartAt: row.preferred_start_at,
    preferredEndAt: row.preferred_end_at,
    urgency: row.urgency,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    providerResponseStatus: row.provider_response_status,
    providerResponseNote: row.provider_response_note,
    providerResponseReason: row.provider_response_reason ?? null,
    providerResponseUpdatedAt: row.provider_response_updated_at,
  };
}

function mapQuote(row) {
  if (!row) return null;
  return {
    id: row.id,
    serviceRequestId: row.service_request_id,
    providerId: row.provider_id,
    serviceId: row.service_id,
    amountMinor: Number(row.amount_minor),
    currency: row.currency,
    message: row.message,
    proposedStartAt: row.proposed_start_at,
    proposedEndAt: row.proposed_end_at,
    timeWindowConfirmed: row.time_window_confirmed ?? false,
    outsideAvailabilityConfirmed: row.outside_availability_confirmed ?? false,
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapProviderQuote(row) {
  return {
    ...mapQuote(row),
    request: {
      id: row.service_request_id,
      rawQuery: row.request_raw_query,
      description: row.request_description,
      urgency: row.request_urgency,
      status: row.request_status,
      preferredStartAt: row.request_preferred_start_at,
      preferredEndAt: row.request_preferred_end_at,
    },
  };
}

function mapBooking(row) {
  if (!row) return null;
  return {
    id: row.id,
    customerId: row.customer_id,
    providerId: row.provider_id,
    serviceId: row.service_id,
    serviceRequestId: row.service_request_id,
    quoteId: row.quote_id,
    locationId: row.location_id,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    agreedPriceMinor: Number(row.agreed_price_minor),
    currency: row.currency,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function createServiceRequest(customerId, request, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO service_requests
        (customer_id, category_id, location_id, raw_query, description,
         budget_min_minor, budget_max_minor, currency, preferred_start_at,
         preferred_end_at, urgency, status,
         provider_id, service_id, submission_id, submission_fingerprint)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
              $13, $14, $15, $16)
      RETURNING *
    `,
    [
      customerId,
      request.categoryId ?? null,
      request.locationId,
      request.rawQuery,
      request.description ?? null,
      request.budgetMinMinor ?? null,
      request.budgetMaxMinor ?? null,
      request.currency || 'TRY',
      request.preferredStartAt ?? null,
      request.preferredEndAt ?? null,
      request.urgency || 'normal',
      request.status || 'open',
      request.providerId ?? null,
      request.serviceId ?? null,
      request.submissionId ?? null,
      request.submissionFingerprint ?? null,
    ],
  );
  return mapServiceRequest(result.rows[0]);
}

async function findServiceRequestById(id, client, lock = false) {
  const result = await queryable(client).query(
    `SELECT * FROM service_requests WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
  return mapServiceRequest(result.rows[0]);
}

// Returns the stored fingerprint next to the request so an idempotent replay
// is compared against the original submission rather than against current,
// mutable request fields.
async function findServiceRequestSubmission(customerId, submissionId, client) {
  const result = await queryable(client).query(
    'SELECT * FROM service_requests WHERE customer_id = $1 AND submission_id = $2',
    [customerId, submissionId],
  );

  if (result.rowCount === 0) return null;
  return {
    serviceRequest: mapServiceRequest(result.rows[0]),
    submissionFingerprint: result.rows[0].submission_fingerprint,
  };
}

// An empty scope is the admin view. Otherwise a caller sees their own requests
// plus, when they hold a provider profile, requests addressed to them. A NULL
// provider_id is a pre-targeting row and stays visible to every provider while
// it is still taking quotes, which is the behaviour those rows were created
// under. A dual-role account matches both clauses.
async function listServiceRequests(filters, scope, client) {
  const conditions = [];
  const values = [];
  const visibility = [];
  if (scope.customerId) {
    values.push(scope.customerId);
    visibility.push(`customer_id = $${values.length}`);
  }
  if (scope.providerId) {
    values.push(scope.providerId);
    visibility.push(`provider_id = $${values.length}`);
    visibility.push(`(provider_id IS NULL AND status IN ('open', 'matched', 'quoted'))`);
  }
  if (visibility.length) conditions.push(`(${visibility.join(' OR ')})`);
  if (filters.status) {
    values.push(filters.status);
    conditions.push(`status = $${values.length}`);
  }
  if (filters.excludeStatus) {
  values.push(filters.excludeStatus);
  conditions.push(`status <> $${values.length}`);
  }
  if (filters.categoryId) {
    values.push(filters.categoryId);
    conditions.push(`category_id = $${values.length}`);
  }

  if (filters.providerResponseStatus) {
    values.push(filters.providerResponseStatus);
    conditions.push(`provider_response_status = $${values.length}`,);
  }

  values.push(filters.limit, (filters.page - 1) * filters.limit);
  const result = await queryable(client).query(
    `
      SELECT *, COUNT(*) OVER()::INTEGER AS total_count
      FROM service_requests
      ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
      ORDER BY created_at DESC, id DESC
      LIMIT $${values.length - 1} OFFSET $${values.length}
    `,
    values,
  );
  return {
    items: result.rows.map(mapServiceRequest),
    total: result.rows[0]?.total_count || 0,
  };
}

async function updateServiceRequest(id, changes, client) {
  const columnMap = {
    description: 'description',
    categoryId: 'category_id',
    locationId: 'location_id',
    budgetMinMinor: 'budget_min_minor',
    budgetMaxMinor: 'budget_max_minor',
    currency: 'currency',
    preferredStartAt: 'preferred_start_at',
    preferredEndAt: 'preferred_end_at',
    urgency: 'urgency',
    status: 'status',
  };
  const entries = Object.entries(changes).filter(([, value]) => value !== undefined);
  const assignments = entries.map(([field], index) => `${columnMap[field]} = $${index + 2}`);
  const result = await queryable(client).query(
    `UPDATE service_requests SET ${assignments.join(', ')} WHERE id = $1 RETURNING *`,
    [id, ...entries.map(([, value]) => value)],
  );
  return mapServiceRequest(result.rows[0]);
}

async function setServiceRequestStatus(id, status, client) {
  const result = await queryable(client).query(
    'UPDATE service_requests SET status = $2 WHERE id = $1 RETURNING *',
    [id, status],
  );
  return mapServiceRequest(result.rows[0]);
}

async function createQuote(requestId, providerId, quote, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO quotes
        (service_request_id, provider_id, service_id, amount_minor, currency,
         message, proposed_start_at, proposed_end_at, expires_at,
         time_window_confirmed, outside_availability_confirmed)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING *
    `,
    [
      requestId,
      providerId,
      quote.serviceId ?? null,
      quote.amountMinor,
      quote.currency,
      quote.message ?? null,
      quote.proposedStartAt ?? null,
      quote.proposedEndAt ?? null,
      quote.expiresAt ?? null,
      quote.timeWindowConfirmed ?? false,
      quote.outsideAvailabilityConfirmed ?? false,
    ],
  );
  return mapQuote(result.rows[0]);
}

async function findQuoteById(id, client, lock = false) {
  const result = await queryable(client).query(
    `SELECT * FROM quotes WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
  return mapQuote(result.rows[0]);
}

async function listQuotesForRequest(requestId, filters, providerId, client) {
  const conditions = ['service_request_id = $1'];
  const values = [requestId];
  if (providerId) {
    values.push(providerId);
    conditions.push(`provider_id = $${values.length}`);
  }
  if (filters.status) {
    values.push(filters.status);
    conditions.push(`status = $${values.length}`);
  }
  values.push(filters.limit, (filters.page - 1) * filters.limit);
  const result = await queryable(client).query(
    `
      SELECT *, COUNT(*) OVER()::INTEGER AS total_count
      FROM quotes
      WHERE ${conditions.join(' AND ')}
      ORDER BY created_at DESC, id DESC
      LIMIT $${values.length - 1} OFFSET $${values.length}
    `,
    values,
  );
  return {
    items: result.rows.map(mapQuote),
    total: result.rows[0]?.total_count || 0,
  };
}

async function listQuotesForProvider(providerId, filters, client) {
  const conditions = ['q.provider_id = $1'];
  const values = [providerId];

  if (filters.status) {
    values.push(filters.status);
    conditions.push(`q.status = $${values.length}`);
  }

  values.push(
    filters.limit,
    (filters.page - 1) * filters.limit,
  );

  const result = await queryable(client).query(
    `
      SELECT
        q.*,
        sr.raw_query AS request_raw_query,
        sr.description AS request_description,
        sr.urgency AS request_urgency,
        sr.status AS request_status,
        sr.preferred_start_at AS request_preferred_start_at,
        sr.preferred_end_at AS request_preferred_end_at,
        COUNT(*) OVER()::INTEGER AS total_count
      FROM quotes q
      JOIN service_requests sr
        ON sr.id = q.service_request_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY q.created_at DESC, q.id DESC
      LIMIT $${values.length - 1}
      OFFSET $${values.length}
    `,
    values,
  );

  return {
    items: result.rows.map(mapProviderQuote),
    total: result.rows[0]?.total_count || 0,
  };
}

async function updateQuote(id, changes, client) {
  const columnMap = {
    serviceId: 'service_id',
    amountMinor: 'amount_minor',
    currency: 'currency',
    message: 'message',
    proposedStartAt: 'proposed_start_at',
    proposedEndAt: 'proposed_end_at',
    timeWindowConfirmed: 'time_window_confirmed',
    outsideAvailabilityConfirmed: 'outside_availability_confirmed',
    expiresAt: 'expires_at',
    status: 'status',
  };
  const entries = Object.entries(changes).filter(([, value]) => value !== undefined);
  const assignments = entries.map(([field], index) => `${columnMap[field]} = $${index + 2}`);
  const result = await queryable(client).query(
    `UPDATE quotes SET ${assignments.join(', ')} WHERE id = $1 RETURNING *`,
    [id, ...entries.map(([, value]) => value)],
  );
  return mapQuote(result.rows[0]);
}

async function rejectOtherPendingQuotes(requestId, acceptedQuoteId, client) {
  const result = await queryable(client).query(
    `
      UPDATE quotes
      SET status = 'rejected'
      WHERE service_request_id = $1
        AND id <> $2
        AND status = 'pending'
      RETURNING *
    `,
    [
      requestId,
      acceptedQuoteId,
    ],
  );
  return result.rows.map(mapQuote);
}

// Booking cancellation closes the whole request: every quote that is still
// live on it (the accepted one, plus any still pending) goes to a terminal
// status so it can no longer be accepted or booked.
async function closeOpenQuotesForRequest(requestId, status, client) {
  await queryable(client).query(
    `
      UPDATE quotes
      SET status = $2
      WHERE service_request_id = $1 AND status IN ('pending', 'accepted')
    `,
    [requestId, status],
  );
}

async function createBooking(booking, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO bookings
        (customer_id, provider_id, service_id, service_request_id, quote_id,
         location_id, starts_at, ends_at, agreed_price_minor, currency, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING *
    `,
    [
      booking.customerId,
      booking.providerId,
      booking.serviceId,
      booking.serviceRequestId,
      booking.quoteId,
      booking.locationId,
      booking.startsAt,
      booking.endsAt,
      booking.agreedPriceMinor,
      booking.currency,
      booking.status ?? 'pending',
    ],
  );
  return mapBooking(result.rows[0]);
}

async function findBookingById(id, client, lock = false) {
  const result = await queryable(client).query(
    `SELECT * FROM bookings WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
  return mapBooking(result.rows[0]);
}

async function listBookings(filters, scope, client) {
  const conditions = [];
  const values = [];
  if (!scope.admin) {
    const participantConditions = [];
    if (scope.customerId) {
      values.push(scope.customerId);
      participantConditions.push(`customer_id = $${values.length}`);
    }
    if (scope.providerId) {
      values.push(scope.providerId);
      participantConditions.push(`provider_id = $${values.length}`);
    }
    conditions.push(`(${participantConditions.join(' OR ')})`);
  }
  if (filters.status) {
    values.push(filters.status);
    conditions.push(`status = $${values.length}`);
  }
  values.push(filters.limit, (filters.page - 1) * filters.limit);
  const result = await queryable(client).query(
    `
      SELECT *, COUNT(*) OVER()::INTEGER AS total_count
      FROM bookings
      ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
      ORDER BY starts_at DESC, id DESC
      LIMIT $${values.length - 1} OFFSET $${values.length}
    `,
    values,
  );
  return {
    items: result.rows.map(mapBooking),
    total: result.rows[0]?.total_count || 0,
  };
}

async function updateBookingStatus(id, status, client) {
  const result = await queryable(client).query(
    'UPDATE bookings SET status = $2 WHERE id = $1 RETURNING *',
    [id, status],
  );
  return mapBooking(result.rows[0]);
}

async function markProviderNeedsInformation(serviceRequestId, providerId, client) {
  const result = await queryable(client).query(
    `
      UPDATE service_requests
      SET
        provider_response_status = 'needs_information',
        provider_response_note = NULL,
        provider_response_reason = NULL,
        provider_response_updated_at = NOW()
      WHERE id = $1
        AND provider_id = $2
        AND status = 'open'
      RETURNING *
    `,
    [
      serviceRequestId,
      providerId,
    ],
  );

  return mapServiceRequest(result.rows[0]);
}

async function resetProviderResponseToPending(serviceRequestId, providerId, client) {
  const result = await queryable(client).query(
    `
      UPDATE service_requests
      SET
        provider_response_status = 'pending',
        provider_response_note = NULL,
        provider_response_reason = NULL,
        provider_response_updated_at = NULL
      WHERE id = $1
        AND provider_id = $2
        AND provider_response_status = 'needs_information'
      RETURNING *
    `,
    [
      serviceRequestId,
      providerId,
    ],
  );

  return mapServiceRequest(result.rows[0]);
}

async function updateProviderResponse(id, providerId, providerResponse, client) {
  const result = await queryable(client).query(
    `
      UPDATE service_requests
      SET
        provider_response_status = $3,
        provider_response_note = $4,
        provider_response_reason = $5,
        provider_response_updated_at = NOW(),
        status = 'closed'
      WHERE id = $1
        AND provider_id = $2
      RETURNING *
    `,
    [
      id,
      providerId,
      providerResponse.status,
      providerResponse.note ?? null,
      providerResponse.reason ?? null,
    ],
  );

  return mapServiceRequest(result.rows[0]);
}

module.exports = {
  closeOpenQuotesForRequest,
  createBooking,
  createQuote,
  createServiceRequest,
  findBookingById,
  findQuoteById,
  findServiceRequestById,
  findServiceRequestSubmission,
  listBookings,
  listQuotesForProvider,
  listQuotesForRequest,
  listServiceRequests,
  rejectOtherPendingQuotes,
  setServiceRequestStatus,
  updateBookingStatus,
  updateQuote,
  updateServiceRequest,
  updateProviderResponse,
  markProviderNeedsInformation,
  resetProviderResponseToPending,
};
