const crypto = require('node:crypto');
const { withTransaction } = require('../config/database');
const { serverConfig } = require('../config/env');
const marketplaceRepository = require('../repositories/marketplace.repository');
const providerRepository = require('../repositories/provider.repository');
const supportRepository = require('../repositories/support.repository');
const stripePaymentRepository = require('../repositories/stripe-payment.repository');
const workflowRepository = require('../repositories/workflow.repository');
const { AppError } = require('../utils/app-error');
const pricingDeclarationRepository = require('../pricing/declaration.repository');
const { assertProviderSlot } = require('./booking-availability.service');
const { paginationMeta } = require('../validators/common.validators');
const { recordInteraction } = require('./interaction.service');
const { publishConversationCreated, publishMessageCreated } = require('../realtime/publisher');
const { createNotification, NOTIFICATION_TYPES } = require('./notification.service');

async function getProviderForUser(userId, client) {
  return providerRepository.findProviderByUserId(userId, client);
}

async function attachLocations(records, client) {
  if (!Array.isArray(records) || records.length === 0) {
    return [];
  }

  const locations = await marketplaceRepository.findLocationsByIds(
    records.map((record) => record.locationId),
    client,
  );

  const locationsById = new Map(
    locations.map((location) => [
      location.id,
      location,
    ]),
  );

  return records.map((record) => ({
    ...record,
    location:
      locationsById.get(record.locationId)
      ?? null,
  }));
}

async function attachLocation(record, client) {
  if (!record) {
    return record;
  }

  const [recordWithLocation] = await attachLocations(
    [record],
    client,
  );

  return recordWithLocation;
}

async function categoryPathIsActive(categoryId, client) {
  if (!client) {
    return Boolean(await marketplaceRepository.findAvailableCategoryById(categoryId));
  }

  const visited = new Set();
  let currentId = categoryId;
  while (currentId) {
    if (visited.has(currentId)) return false;
    visited.add(currentId);

    const category = await marketplaceRepository.lockCategoryById(client, currentId);
    if (!category || !category.isActive) return false;
    currentId = category.parentId;
  }
  return true;
}

async function validateRequestReferences(request, customerId, client) {
  const location = await marketplaceRepository.findLocationForUser(
    request.locationId,
    customerId,
    client,
  );

  if (!location) {
    throw new AppError(
      400,
      'INVALID_LOCATION',
      'Location does not exist or is not available to this customer.',
    );
  }

  if (request.categoryId) {
    if (!(await categoryPathIsActive(request.categoryId, client))) {
      throw new AppError(
        400,
        'INVALID_CATEGORY',
        'Category or one of its parents is inactive.',
      );
    }
  }
}

function withoutCustomerId(request) {
  const { customerId: _customerId, ...safeRequest } = request;
  return safeRequest;
}

function withoutConversationCustomerId(conversation) {
  const { customerId: _customerId, ...safeConversation } = conversation;
  return safeConversation;
}

const QUOTABLE_STATUSES = ['open', 'matched', 'quoted'];

function serviceRequestNotFound() {
  return new AppError(404, 'SERVICE_REQUEST_NOT_FOUND', 'Service request was not found.');
}

// Who the request is addressed to. A targeted request belongs to its recipient
// alone; provider_id IS NULL marks a row created before Week 7 targeting, which
// keeps its original behaviour of being addressed to every provider.
function providerIsAddressed(serviceRequest, providerId) {
  if (!providerId) return false;
  if (!serviceRequest.providerId) return true;
  return serviceRequest.providerId === providerId;
}

// Reading is narrower than being addressed: a legacy public request is readable
// only while it still takes quotes, whereas the named recipient of a targeted
// request keeps access through booking and closure.
function providerMayReadRequest(serviceRequest, providerId) {
  if (!providerIsAddressed(serviceRequest, providerId)) return false;
  return Boolean(serviceRequest.providerId)
    || QUOTABLE_STATUSES.includes(serviceRequest.status);
}

async function requireEligibleProviderForCommitment(providerId, client) {

  const provider = await providerRepository.lockProviderById(client, providerId);

  if (!provider) {
    throw new AppError(
      409,
      'PROVIDER_NOT_ELIGIBLE',
      'Provider is not eligible for new business.',
    );
  }

  if (provider.operationalStatus !== 'active') {
    throw new AppError(
      409,
      'PROVIDER_SUSPENDED',
      'Provider operations are suspended.',
    );
  }

  const eligible = await providerRepository.findPublicProviderById(
    providerId,
    client,
  );

  if (!eligible) {
    throw new AppError(
      409,
      'PROVIDER_NOT_ELIGIBLE',
      'Provider is not eligible for new business.',
    );
  }

  return provider;
}

async function withEligibleProvider(providerId, work) {
  return withTransaction(async (client) => {
    await requireEligibleProviderForCommitment(providerId, client);
    return work(client);
  });
}

async function requireAvailableService(serviceId, providerId, client) {
  if (client) {
    // Hold the Service row until commit so admin removal cannot pass this check
    // before a new Request or Quote is written.
    await marketplaceRepository.lockServiceById(client, serviceId);
  }
  const service = await marketplaceRepository.findPublicServiceById(serviceId, client);
  if (!service || service.providerId !== providerId) {
    throw new AppError(
      400,
      'INVALID_SERVICE',
      'Service must be active, available, and owned by the provider.',
    );
  }

  if (client && !(await categoryPathIsActive(service.categoryId, client))) {
    throw new AppError(400, 'INVALID_SERVICE', 'Service category is inactive.');
  }

  return service;
}

async function requireNoAdminRemovedService(quote, serviceRequest, client) {
  const serviceIds = [...new Set([
    quote.serviceId,
    serviceRequest.serviceId,
  ].filter(Boolean))].sort();

  for (const serviceId of serviceIds) {
    const service = await marketplaceRepository.lockServiceById(client, serviceId);
    if (!service || service.adminRemovedAt) {
      throw new AppError(
        409,
        'SERVICE_ADMIN_REMOVED',
        'An administrator removed this service; new commitments are unavailable.',
      );
    }

    if (!(await categoryPathIsActive(service.categoryId, client))) {
      throw new AppError(
        409,
        'SERVICE_CATEGORY_INACTIVE',
        'The service category is inactive; new commitments are unavailable.',
      );
    }
  }
}

async function validateRequestTarget(request, client) {
  const provider = await providerRepository.lockProviderById(
    client,
    request.providerId,
  );

  if (!provider) {
    throw new AppError(
      400,
      'INVALID_PROVIDER',
      'Targeted provider does not exist or is unavailable.',
    );
  }

  if (provider.operationalStatus !== 'active') {
    throw new AppError(
      409,
      'PROVIDER_SUSPENDED',
      'Provider operations are suspended.',
    );
  }

  const eligible = await providerRepository.findPublicProviderById(
    request.providerId,
    client,
  );

  if (!eligible) {
    throw new AppError(
      400,
      'INVALID_PROVIDER',
      'Targeted provider does not exist or is unavailable.',
    );
  }

  if (request.serviceId) {
    await requireAvailableService(request.serviceId, request.providerId, client);
  }
}

function normalizeTimestamp(value) {
  return value ? new Date(value).toISOString() : null;
}

// Hashed once, from the creation payload with the same defaults the repository
// applies, so an identical retry hashes identically while a changed payload
// does not. Timestamps are normalised so two spellings of one instant agree.
function fingerprintSubmission(request) {
  const normalized = {
    budgetMaxMinor: request.budgetMaxMinor ?? null,
    budgetMinMinor: request.budgetMinMinor ?? null,
    categoryId: request.categoryId ?? null,
    currency: request.currency || 'TRY',
    description: request.description ?? null,
    locationId: request.locationId,
    preferredEndAt: normalizeTimestamp(request.preferredEndAt),
    preferredStartAt: normalizeTimestamp(request.preferredStartAt),
    providerId: request.providerId,
    rawQuery: request.rawQuery,
    serviceId: request.serviceId ?? null,
    status: request.status || 'open',
    urgency: request.urgency || 'normal',
  };

  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

async function findSubmissionReplay(
  customerId,
  submissionId,
  fingerprint,
  client,
) {
  const stored = await workflowRepository.findServiceRequestSubmission(
    customerId,
    submissionId,
    client,
  );

  if (!stored) {
    return null;
  }

  if (stored.submissionFingerprint !== fingerprint) {
    throw new AppError(
      409,
      'SUBMISSION_PAYLOAD_MISMATCH',
      'This submissionId was already used for a different service request.',
    );
  }

  return {
    serviceRequest: await attachLocation(stored.serviceRequest, client),
    replayed: true,
  };
}

async function createServiceRequest(userId, request) {
  const submissionFingerprint = request.submissionId
    ? fingerprintSubmission(request)
    : null;

  if (request.submissionId) {
    const replay = await findSubmissionReplay(
      userId,
      request.submissionId,
      submissionFingerprint,
    );
    if (replay) return replay;
  }

  try {
    return await withTransaction(async (client) => {
      if (request.submissionId) {
        const replay = await findSubmissionReplay(
          userId,
          request.submissionId,
          submissionFingerprint,
          client,
        );
        if (replay) return replay;

        // Wait for any earlier creation or suspension of this Provider to
        // finish, then check again for a committed submission replay.
        await providerRepository.lockProviderById(client, request.providerId);

        const committedReplay = await findSubmissionReplay(
          userId,
          request.submissionId,
          submissionFingerprint,
          client,
        );
        if (committedReplay) return committedReplay;
      }

      // Establish the same Provider -> Service -> Category lock order as Quote
      // creation, while preserving reference validation error precedence.
      await providerRepository.lockProviderById(client, request.providerId);
      if (request.serviceId) {
        await marketplaceRepository.lockServiceById(client, request.serviceId);
      }
      await validateRequestReferences(request, userId, client);
      await validateRequestTarget(request, client);

      const created = await workflowRepository.createServiceRequest(
        userId,
        {
          ...request,
          submissionFingerprint,
        },
        client,
      );

      const serviceRequest = await attachLocation(created, client);
      const provider = await providerRepository.findProviderById(
        serviceRequest.providerId,
        client,
      );

      await createNotification(
        provider.userId,
        NOTIFICATION_TYPES.SERVICE_REQUEST_RECEIVED,
        {
          metadata: {
            requestId: serviceRequest.id,
            providerId: serviceRequest.providerId,
          },
          dedupeKey: `service_request_received:${serviceRequest.id}`,
        },
        client,
      );

      return {
        serviceRequest,
        replayed: false,
      };
    });
  } catch (error) {
    if (
      error?.code === '23505'
      && error.constraint === 'service_requests_customer_submission_unique'
    ) {
      const replay = await findSubmissionReplay(
        userId,
        request.submissionId,
        submissionFingerprint,
      );
      if (replay) return replay;
    }
    throw error;
  }
}

async function listServiceRequests(userId, roles, query) {
  const isAdmin = roles.includes('admin');

  const provider = roles.includes('provider')
    ? await getProviderForUser(userId)
    : null;

  const scope = isAdmin
    ? {}
    : { customerId: userId, providerId: provider?.id };

  const result = await workflowRepository
    .listServiceRequests(
      query,
      scope,
    );

  // A dual-role account sees its own requests in full and requests addressed to
  // it as a provider with the customer identity removed.
  const visibleRequests = result.items.map((item) => (
    isAdmin
      || item.customerId === userId
      ? item
      : withoutCustomerId(item)
  ));

  const serviceRequests = await attachLocations(
    visibleRequests,
  );

  return {
    serviceRequests,
    pagination:
      paginationMeta(
        query,
        result.total,
      ),
  };
}

async function getServiceRequest(id, userId, roles) {
  const serviceRequest = await workflowRepository
    .findServiceRequestById(id);

  if (!serviceRequest) {
    throw serviceRequestNotFound();
  }

  if (serviceRequest.customerId === userId || roles.includes('admin')) {
    return attachLocation(serviceRequest);
  }

  const provider = roles.includes('provider')
    ? await getProviderForUser(userId)
    : null;

  if (provider) {
    if (
      providerMayReadRequest(
        serviceRequest,
        provider.id,
      )
    ) {
      return attachLocation(
        withoutCustomerId(
          serviceRequest,
        ),
      );
    }
    // 404 rather than 403: confirming to a provider that a request exists but
    // is addressed to a competitor is itself a disclosure.
    throw serviceRequestNotFound();
  }

  throw new AppError(
    403,
    'FORBIDDEN',
    'You cannot access this service request.',
  );
}

async function updateServiceRequest(id, userId, changes) {
  const applyUpdate = async (current, client) => {
    if (!current) {
      throw new AppError(
        404,
        'SERVICE_REQUEST_NOT_FOUND',
        'Service request was not found.',
      );
    }

    if (current.customerId !== userId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You cannot modify this service request.',
      );
    }

    const allowedTransitions = {
      draft: ['open', 'cancelled'],
      open: ['cancelled', 'closed'],
      matched: ['cancelled', 'closed'],
      quoted: ['cancelled', 'closed'],
      booked: ['closed'],
      cancelled: [],
      closed: [],
    };

    if (
      changes.status
      && !allowedTransitions[current.status].includes(changes.status)
    ) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        'Service request status transition is not allowed.',
      );
    }

    const merged = { ...current, ...changes };

    if (
      merged.budgetMinMinor != null
      && merged.budgetMaxMinor != null
      && merged.budgetMaxMinor < merged.budgetMinMinor
    ) {
      throw new AppError(
        400,
        'INVALID_BUDGET_RANGE',
        'Budget maximum must be at least the minimum.',
      );
    }

    if (
      merged.preferredStartAt
      && merged.preferredEndAt
      && new Date(merged.preferredEndAt) <= new Date(merged.preferredStartAt)
    ) {
      throw new AppError(
        400,
        'INVALID_TIME_WINDOW',
        'Preferred end time must be later than the start.',
      );
    }

    if (changes.locationId || changes.categoryId) {
      await validateRequestReferences(merged, userId, client);
    }

    const updated = await workflowRepository.updateServiceRequest(
      id,
      changes,
      client,
    );

    return attachLocation(updated, client);
  };

  if (changes.status !== 'open') {
    const current = await workflowRepository.findServiceRequestById(id);
    return applyUpdate(current);
  }

  const snapshot = await workflowRepository.findServiceRequestById(id);

  if (!snapshot) {
    throw new AppError(
      404,
      'SERVICE_REQUEST_NOT_FOUND',
      'Service request was not found.',
    );
  }

  if (snapshot.customerId !== userId) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You cannot modify this service request.',
    );
  }

  if (snapshot.status !== 'draft') {
    return applyUpdate(snapshot);
  }

  return withTransaction(async (client) => {
    if (snapshot.providerId) {
      await validateRequestTarget(snapshot, client);
    }

    const current = await workflowRepository.findServiceRequestById(
      id,
      client,
      true,
    );

    if (!current) {
      throw new AppError(
        404,
        'SERVICE_REQUEST_NOT_FOUND',
        'Service request was not found.',
      );
    }

    if (current.providerId !== snapshot.providerId) {
      throw new AppError(
        409,
        'REQUEST_TARGET_CHANGED',
        'Service request target changed during this update.',
      );
    }

    if (current.providerId) {
      await validateRequestTarget(current, client);
    }

    return applyUpdate(current, client);
  });
}

async function createQuote(requestId, userId, quote) {
  const provider = await getProviderForUser(userId);

  if (!provider) {
    throw new AppError(
      403,
      'PROVIDER_PROFILE_REQUIRED',
      'A provider profile is required.',
    );
  }
  if (quote.serviceId) {
    await requireAvailableService(quote.serviceId, provider.id);
  }

  if (quote.expiresAt && new Date(quote.expiresAt) <= new Date()) {
    throw new AppError(
      400,
      'INVALID_EXPIRY',
      'Quote expiry must be in the future.',
    );
  }

  try {
    const created = await withEligibleProvider(
      provider.id,
      async (client) => {
        const serviceRequest =
          await workflowRepository.findServiceRequestById(
            requestId,
            client,
            true,
          );
      if (!serviceRequest) {
        throw serviceRequestNotFound();
      }

      if (serviceRequest.customerId === userId) {
        throw new AppError(
          403,
          'CANNOT_QUOTE_OWN_REQUEST',
          'You cannot quote your own service request.',
        );
      }

      if (!providerIsAddressed(serviceRequest, provider.id)) {
        throw serviceRequestNotFound();
      }

      if (!QUOTABLE_STATUSES.includes(serviceRequest.status)) {
        throw new AppError(
          409,
          'REQUEST_NOT_QUOTABLE',
          'This service request is not accepting quotes.',
        );
      }

      for (const serviceId of [...new Set([
        quote.serviceId,
        serviceRequest.serviceId,
      ].filter(Boolean))].sort()) {
        await requireAvailableService(serviceId, provider.id, client);
      }

      if (quote.currency && quote.currency !== serviceRequest.currency) {
        throw new AppError(
          400,
          'CURRENCY_MISMATCH',
          'Quote currency must match the service request.',
        );
      }

      const window = await validateQuoteWindow(provider.id, quote, serviceRequest, client);
      const inheritedServiceId = quote.serviceId || serviceRequest.serviceId;
      let inheritedPricing = null;
      if (inheritedServiceId) {
        const source = await pricingDeclarationRepository.readSource(
          'service', inheritedServiceId, userId, client, { provider: true, lock: true },
        );
        const details = pricingDeclarationRepository.currentDeclaration(source);
        if (details && source.review_status !== 'rejected'
          && source.category_id === serviceRequest.categoryId
          && details.currency.code === (quote.currency || serviceRequest.currency)) {
          inheritedPricing = details;
        }
      }
      const result = await workflowRepository.createQuote(
        requestId,
        provider.id,
        {
          ...quote,
          ...window,
          currency:
            quote.currency || serviceRequest.currency,
        },
        client,
      );

      if (inheritedPricing) {
        await pricingDeclarationRepository.declare('quote', {
          id: result.id,
          category_id: serviceRequest.categoryId,
          amount_minor: String(result.amountMinor),
          currency: result.currency,
        }, userId, inheritedPricing, client);
      }

      if (serviceRequest.providerResponseStatus === 'needs_information') {
        await workflowRepository.resetProviderResponseToPending(
          requestId,
          provider.id,
          client,
        );
      }

      if (serviceRequest.status === 'open' || serviceRequest.status === 'matched') {
        await workflowRepository.setServiceRequestStatus(
          requestId,
          'quoted',
          client,
        );
      }

      await supportRepository.createNotification(
        serviceRequest.customerId,
        {
          type: 'quote_received',
          title: 'New quote received',
          body:
            'A provider submitted a quote for your service request.',
          metadata: {
            quoteId: result.id,
            requestId,
          },
        },
        client,
      );

      return result;
    });

    await recordInteraction({
      userId,
      type: 'request_quote',
      providerId: provider.id,
      serviceId: created.serviceId,
      requestId,
    });

    return created;
  } catch (error) {
    if (error?.code === '23505' && error.constraint === 'quotes_request_provider_unique') {
      throw new AppError(
        409,
        'QUOTE_EXISTS',
        'This provider already quoted the service request.',
      );
    }

    throw error;
  }
}

async function getQuoteAccess(quoteId, userId, roles) {
  const quote = await workflowRepository.findQuoteById(quoteId);
  if (!quote) throw new AppError(404, 'QUOTE_NOT_FOUND', 'Quote was not found.');
  const request = await workflowRepository.findServiceRequestById(quote.serviceRequestId);
  const provider = roles.includes('provider') ? await getProviderForUser(userId) : null;
  const isCustomerOwner = request.customerId === userId;
  const isProviderOwner = provider?.id === quote.providerId;
  if (!isCustomerOwner && !isProviderOwner && !roles.includes('admin')) {
    throw new AppError(403, 'FORBIDDEN', 'You cannot access this quote.');
  }
  return { isCustomerOwner, isProviderOwner, provider, quote, request };
}

async function listQuotes(requestId, userId, roles, query) {
  const request = await workflowRepository.findServiceRequestById(requestId);
  if (!request) throw new AppError(404, 'SERVICE_REQUEST_NOT_FOUND', 'Service request was not found.');
  let providerId;
  if (request.customerId !== userId && !roles.includes('admin')) {
    const provider = roles.includes('provider') ? await getProviderForUser(userId) : null;
    if (!provider) throw new AppError(403, 'FORBIDDEN', 'You cannot access these quotes.');
    if (!providerIsAddressed(request, provider.id)) throw serviceRequestNotFound();
    providerId = provider.id;
  }
  const result = await workflowRepository.listQuotesForRequest(requestId, query, providerId);
  return { quotes: result.items, pagination: paginationMeta(query, result.total) };
}

async function listProviderQuotes(userId, query) {
  const provider = await getProviderForUser(userId);

  if (!provider) {
    throw new AppError(
      403,
      'PROVIDER_PROFILE_REQUIRED',
      'A provider profile is required.',
    );
  }

  const result = await workflowRepository.listQuotesForProvider(
    provider.id,
    query,
  );

  return {
    quotes: result.items,
    pagination: paginationMeta(query, result.total),
  };
}

async function getQuote(id, userId, roles) {
  return (await getQuoteAccess(id, userId, roles)).quote;
}

async function validateQuoteWindow(providerId, quote, serviceRequest, client) {
  let { proposedStartAt, proposedEndAt } = quote;
  const hasStart = quote.proposedStartAt != null;
  const hasEnd = quote.proposedEndAt != null;

  if (hasStart !== hasEnd) {
    throw new AppError(
      400,
      'INVALID_TIME_WINDOW',
      'Proposed start and end time must be provided together.',
    );
  }

  if (!hasStart) {
    proposedStartAt = serviceRequest.preferredStartAt;
    proposedEndAt = serviceRequest.preferredEndAt;
    if (!proposedStartAt || !proposedEndAt) {
      return {
        proposedStartAt: null,
        proposedEndAt: null,
        timeWindowConfirmed: false,
        outsideAvailabilityConfirmed: false,
      };
    }
  }

  if (new Date(proposedEndAt) <= new Date(proposedStartAt)) {
    throw new AppError(
      400,
      'INVALID_TIME_WINDOW',
      'Proposed end time must be later than the start time.',
    );
  }

  const availability = await assertProviderSlot(
    providerId,
    proposedStartAt,
    proposedEndAt,
    { client, allowPartialAvailability: true },
  );
  if (availability.status === 'partial' && quote.confirmOutsideAvailability !== true) {
    throw new AppError(
      409,
      'QUOTE_TIME_CONFIRMATION_REQUIRED',
      'This time partly extends outside your availability. Change it or confirm the entire window.',
      { proposedStartAt, proposedEndAt, availability },
    );
  }
  return {
    proposedStartAt,
    proposedEndAt,
    timeWindowConfirmed: true,
    outsideAvailabilityConfirmed: availability.status === 'partial',
  };
}

function quoteWindowMatches(quote, startsAt, endsAt) {
  return quote.proposedStartAt != null && quote.proposedEndAt != null
    && normalizeTimestamp(quote.proposedStartAt) === normalizeTimestamp(startsAt)
    && normalizeTimestamp(quote.proposedEndAt) === normalizeTimestamp(endsAt);
}

function quoteAllowsPartialAvailability(quote, startsAt, endsAt) {
  return quote.timeWindowConfirmed && quote.outsideAvailabilityConfirmed
    && quoteWindowMatches(quote, startsAt, endsAt);
}

async function validateQuoteService(serviceId, providerId) {
  if (!serviceId) return;
  await requireAvailableService(serviceId, providerId);
}

async function updateQuote(id, userId, roles, changes) {
  const access = await getQuoteAccess(id, userId, roles,);

  if (access.quote.status !== 'pending') {
    throw new AppError(
      409,
      'QUOTE_NOT_PENDING',
      'Only pending quotes may be changed.',
    );
  }

  const contentFields = Object.keys(changes).filter((field) => field !== 'status');

  if (changes.confirmOutsideAvailability !== undefined && !access.isProviderOwner) {
    throw new AppError(403, 'FORBIDDEN', 'Only the quoting provider may confirm availability.');
  }

  if (access.isCustomerOwner) {
    if (contentFields.length || !['accepted', 'rejected'].includes(changes.status,)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Customers may only accept or reject a quote.',
      );
    }
  } else if (access.isProviderOwner) {
    if (changes.status && changes.status !== 'withdrawn') {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Providers may only withdraw their own quote.',
      );
    }

    await validateQuoteService(changes.serviceId, access.quote.providerId);

    if (changes.currency && changes.currency !== access.request.currency) {
      throw new AppError(
        400,
        'CURRENCY_MISMATCH',
        'Quote currency must match the service request.',
      );
    }
  } else if (!roles.includes('admin')) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You cannot update this quote.',
    );
  }

  const proposedWindowChanged =
    Object.prototype.hasOwnProperty.call(
      changes,
      'proposedStartAt',
    )
    || Object.prototype.hasOwnProperty.call(
      changes,
      'proposedEndAt',
    );

  const { confirmOutsideAvailability, ...storedChanges } = changes;
  const applyContentChanges = async (locked, client) => {
    const merged = { ...locked, ...storedChanges };
    const windowChanged = proposedWindowChanged && !quoteWindowMatches(
      locked, merged.proposedStartAt, merged.proposedEndAt,
    );
    if (!windowChanged && confirmOutsideAvailability === undefined) return storedChanges;
    const serviceRequest = await workflowRepository.findServiceRequestById(
      locked.serviceRequestId, client, true,
    );
    if (!serviceRequest) throw serviceRequestNotFound();
    const window = await validateQuoteWindow(locked.providerId, {
      ...merged,
      confirmOutsideAvailability,
    }, serviceRequest, client);
    return { ...storedChanges, ...window };
  };

  if (changes.status === 'accepted') {
    const accepted = await withEligibleProvider(
      access.quote.providerId,
      async (client) => {
        const locked =
          await workflowRepository.findQuoteById(
            id,
            client,
            true,
          );

        if (!locked || locked.status !== 'pending') {
          throw new AppError(
            409,
            'QUOTE_NOT_PENDING',
            'Only pending quotes may be accepted.',
          );
        }

        if (locked.expiresAt && locked.expiresAt <= new Date()) {
          throw new AppError(
            409,
            'QUOTE_EXPIRED',
            'Expired quotes cannot be accepted.',
          );
        }

        const serviceRequest = await workflowRepository.findServiceRequestById(
          locked.serviceRequestId,
          client,
          true,
        );
        if (!serviceRequest) throw serviceRequestNotFound();
        await requireNoAdminRemovedService(locked, serviceRequest, client);

        const updated = await workflowRepository.updateQuote(
          id,
          {
            status: 'accepted',
          },
          client,
        );

        const automaticallyRejected = await workflowRepository
          .rejectOtherPendingQuotes(
            locked.serviceRequestId,
            id,
            client,
          );

        await workflowRepository
          .setServiceRequestStatus(
            locked.serviceRequestId,
            'matched',
            client,
          );

        const acceptedProvider = await providerRepository.findProviderById(
          locked.providerId,
          client,
        );

        await supportRepository.createNotification(
          acceptedProvider.userId,
          {
            type: 'quote_accepted',
            title: 'Quote accepted',
            body: 'Your quote was accepted.',
            metadata: {
              quoteId: id,
              requestId:
                locked.serviceRequestId,
              status: 'accepted',
            },
          },
          client,
        );

        for (const rejectedQuote of automaticallyRejected) {
          const rejectedProvider = await providerRepository.findProviderById(
            rejectedQuote.providerId,
            client,
          );
          await supportRepository.createNotification(
            rejectedProvider.userId,
            {
              type: 'quote_rejected',
              title: 'Quote not selected',
              body:
                'Another quote was accepted for this service request.',
              metadata: {
                quoteId: rejectedQuote.id,
                requestId:
                  rejectedQuote.serviceRequestId,
                status: 'rejected',
                reason:
                  'another_quote_accepted',
                acceptedQuoteId: id,
              },
            },
            client,
          );
        }

        return updated;
      },
    );

    await recordInteraction({
      userId,
      type: 'accept_quote',
      providerId: accepted.providerId,
      serviceId: accepted.serviceId,
      requestId: accepted.serviceRequestId,
    });

    return accepted;
  }

  if (changes.status === 'rejected') {
    const runTransaction = contentFields.length
      ? (work) => withEligibleProvider(access.quote.providerId, work)
      : withTransaction;

    return runTransaction(async (client) => {
      const locked = await workflowRepository.findQuoteById(
        id,
        client,
        true,
      );

      if (!locked || locked.status !== 'pending') {
        throw new AppError(
          409,
          'QUOTE_NOT_PENDING',
          'Only pending quotes may be rejected.',
        );
      }

      const updated = await workflowRepository.updateQuote(
        id,
        await applyContentChanges(locked, client),
        client,
      );

      const provider = await providerRepository.findProviderById(
        locked.providerId,
        client,
      );

      await supportRepository.createNotification(
        provider.userId,
        {
          type: 'quote_rejected',
          title: 'Quote rejected',
          body: 'Your quote was rejected.',
          metadata: {
            quoteId: locked.id,
            requestId:
              locked.serviceRequestId,
            status: 'rejected',
            reason: 'customer_rejected',
          },
        },
        client,
      );

      return updated;
    });
  }

  if (changes.status === 'withdrawn') {
    const runTransaction = contentFields.length
      ? (work) => withEligibleProvider(access.quote.providerId, work)
      : withTransaction;

    return runTransaction(async (client) => {
      const locked =
        await workflowRepository.findQuoteById(
          id,
          client,
          true,
        );

      if (!locked || locked.status !== 'pending') {
        throw new AppError(
          409,
          'QUOTE_NOT_PENDING',
          'Only pending quotes may be withdrawn.',
        );
      }

      const serviceRequest = await workflowRepository
        .findServiceRequestById(
          locked.serviceRequestId,
          client,
        );

      if (!serviceRequest) {
        throw new AppError(
          404,
          'SERVICE_REQUEST_NOT_FOUND',
          'Service request was not found.',
        );
      }

      const updated = await workflowRepository.updateQuote(
        id,
        await applyContentChanges(locked, client),
        client,
      );

      await supportRepository.createNotification(
        serviceRequest.customerId,
        {
          type: 'quote_withdrawn',
          title: 'Quote withdrawn',
          body:
            'A provider withdrew a quote for your service request.',
          metadata: {
            quoteId: locked.id,
            requestId:
              locked.serviceRequestId,
            providerId: locked.providerId,
            status: 'withdrawn',
          },
        },
        client,
      );

      return updated;
    });
  }

  return withEligibleProvider(
    access.quote.providerId,
    async (client) => {
      const locked = await workflowRepository.findQuoteById(
        id,
        client,
        true,
      );

      if (!locked || locked.status !== 'pending') {
        throw new AppError(
          409,
          'QUOTE_NOT_PENDING',
          'Only pending quotes may be changed.',
        );
      }

      return workflowRepository.updateQuote(id, await applyContentChanges(locked, client), client);
    },
  );
}

async function createBooking(userId, bookingInput) {
  try {
    // Read the immutable Provider target before taking row locks.
    const quoteSnapshot = await workflowRepository.findQuoteById(
      bookingInput.quoteId,
    );

    if (!quoteSnapshot) {
      throw new AppError(404, 'QUOTE_NOT_FOUND', 'Quote was not found.');
    }

    if (quoteSnapshot.status !== 'accepted') {
      throw new AppError(
        409,
        'QUOTE_NOT_ACCEPTED',
        'A booking requires an accepted quote.',
      );
    }

    // Preserve the existing customer authorization result before revealing
    // whether the Provider is currently eligible to take new business.
    const requestSnapshot =
      await workflowRepository.findServiceRequestById(
        quoteSnapshot.serviceRequestId,
      );

    if (!requestSnapshot || requestSnapshot.customerId !== userId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the request customer can create this booking.',
      );
    }

    const booking = await withEligibleProvider(
      quoteSnapshot.providerId,
      async (client) => {
        const quote = await workflowRepository.findQuoteById(
          bookingInput.quoteId,
          client,
          true,
        );

        if (!quote) {
          throw new AppError(404, 'QUOTE_NOT_FOUND', 'Quote was not found.');
        }

        if (quote.providerId !== quoteSnapshot.providerId) {
          throw new AppError(
            409,
            'QUOTE_PROVIDER_CHANGED',
            'Quote provider changed during booking creation.',
          );
        }

        if (quote.status !== 'accepted') {
          throw new AppError(
            409,
            'QUOTE_NOT_ACCEPTED',
            'A booking requires an accepted quote.',
          );
        }

        const serviceRequest =
          await workflowRepository.findServiceRequestById(
            quote.serviceRequestId,
            client,
            true,
          );

        if (!serviceRequest || serviceRequest.customerId !== userId) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'Only the request customer can create this booking.',
          );
        }

        await requireNoAdminRemovedService(quote, serviceRequest, client);

        const location =
          await marketplaceRepository.findLocationForUser(
            bookingInput.locationId,
            userId,
            client,
          );

        if (!location) {
          throw new AppError(
            400,
            'INVALID_LOCATION',
            'Location does not exist or is not available to this customer.',
          );
        }

        if (quote.timeWindowConfirmed && !quoteWindowMatches(
          quote, bookingInput.startsAt, bookingInput.endsAt,
        )) {
          throw new AppError(409, 'QUOTE_TIME_MISMATCH', 'Booking time must match the accepted quote.');
        }
        await assertProviderSlot(
          quote.providerId,
          bookingInput.startsAt,
          bookingInput.endsAt,
          {
            client,
            allowPartialAvailability: quoteAllowsPartialAvailability(
              quote, bookingInput.startsAt, bookingInput.endsAt,
            ),
          },
        );

        // The provider already agreed to this price and, through the quote's
        // time window, to this time, and the slot was re-checked above. A booking
        // at exactly that time is therefore confirmed straight away so the
        // customer can pay. Any other time still waits for the provider.
        const autoConfirmed = quoteWindowMatches(
          quote, bookingInput.startsAt, bookingInput.endsAt,
        );

        const created = await workflowRepository.createBooking(
          {
            ...bookingInput,
            customerId: userId,
            providerId: quote.providerId,
            serviceId: quote.serviceId,
            serviceRequestId: quote.serviceRequestId,
            agreedPriceMinor: quote.amountMinor,
            currency: quote.currency,
            status: autoConfirmed ? 'confirmed' : 'pending',
          },
          client,
        );

        await workflowRepository.setServiceRequestStatus(
          serviceRequest.id,
          'booked',
          client,
        );

        const provider = await providerRepository.findProviderById(
          quote.providerId,
          client,
        );

        await supportRepository.createNotification(
          provider.userId,
          {
            type: 'booking_created',
            title: 'New booking',
            body: autoConfirmed
              ? 'A customer booked your accepted quote at the quoted time. The booking is confirmed.'
              : 'A customer created a booking from your accepted quote.',
            metadata: {
              bookingId: created.id,
              params: { origin: autoConfirmed ? 'accepted_quote_confirmed' : 'accepted_quote' },
            },
          },
          client,
        );

        return {
          ...created,
          location,
        };
      },
    );

    await recordInteraction({
      userId,
      type: 'booking',
      providerId: booking.providerId,
      serviceId: booking.serviceId,
      requestId: booking.serviceRequestId,
    });

    return booking;
  } catch (error) {
    if (
      error?.code === '23505'
      && [
        'bookings_request_unique',
        'bookings_quote_unique',
        'bookings_request_active_unique',
        'bookings_quote_active_unique',
      ].includes(error.constraint)
    ) {
      throw new AppError(
        409,
        'BOOKING_EXISTS',
        'This accepted quote already has an active booking.',
      );
    }

    throw error;
  }
}

async function bookingScope(userId, roles) {
  return {
    admin: roles.includes('admin'),
    customerId: userId,
    providerId: roles.includes('provider') ? (await getProviderForUser(userId))?.id : undefined,
  };
}

async function listBookings(userId, roles, query) {
  const scope = await bookingScope(userId, roles,);
  const result = await workflowRepository.listBookings(query, scope);

  // listBookings() already limits the rows to the customer, involved provider,
  // or administrator before their locations are loaded.
  const bookings = await attachLocations(result.items);

  return {
    bookings,
    pagination:
      paginationMeta(
        query,
        result.total,
      ),
  };
}

async function authorizeBooking(booking, userId, roles) {
  const provider = roles.includes('provider') ? await getProviderForUser(userId) : null;
  const isCustomerOwner = booking.customerId === userId;
  const isProviderOwner = provider?.id === booking.providerId;
  if (!isCustomerOwner && !isProviderOwner && !roles.includes('admin')) {
    throw new AppError(403, 'FORBIDDEN', 'You cannot access this booking.');
  }
  return { isCustomerOwner, isProviderOwner };
}

async function getBooking(id, userId, roles) {
  const booking = await workflowRepository.findBookingById(id);

  if (!booking) {
    throw new AppError(
      404,
      'BOOKING_NOT_FOUND',
      'Booking was not found.',
    );
  }

  await authorizeBooking(booking, userId, roles);
  return attachLocation(booking);
}

// Cancelling a booking ends the whole job: the booking, its service request
// and every quote still open on that request all reach a terminal status. The
// customer starts again with a new request. Both values are existing members
// of the status CHECK constraints in migration 004.
const REQUEST_STATUS_AFTER_CANCELLATION = 'closed';
const QUOTE_STATUS_AFTER_CANCELLATION = 'expired';

// A confirmed booking is a slot the provider has committed to, so neither
// party may cancel it inside the cutoff before it starts. A pending booking
// has not been confirmed yet and may be cancelled at any time. Admins bypass
// the cutoff. The cutoff is BOOKING_CANCEL_CUTOFF_HOURS (default 24).
//
// Bookings at the quoted time are confirmed as soon as they are made, so the
// customer keeps a short grace period after booking in which they may still
// cancel, even inside the cutoff. The grace period is
// BOOKING_CANCEL_GRACE_MINUTES (default 60); the provider has no grace period.
function withinCustomerGracePeriod(booking) {
  const graceMinutes = serverConfig.bookingCancelGraceMinutes ?? 60;
  const createdAt = new Date(booking.createdAt).getTime();
  return graceMinutes > 0
    && Number.isFinite(createdAt)
    && Date.now() - createdAt < graceMinutes * 60 * 1000;
}

function assertCancellationWindow(booking, roles, access = {}) {
  if (booking.status !== 'confirmed' || roles.includes('admin')) return;
  if (access.isCustomerOwner && withinCustomerGracePeriod(booking)) return;
  const cutoffHours = serverConfig.bookingCancelCutoffHours ?? 24;
  const millisecondsUntilStart = new Date(booking.startsAt).getTime() - Date.now();
  if (millisecondsUntilStart < cutoffHours * 60 * 60 * 1000) {
    throw new AppError(
      409,
      'CANCELLATION_WINDOW_PASSED',
      `A confirmed booking can only be cancelled at least ${cutoffHours} hours before it starts.`,
      { cutoffHours, startsAt: new Date(booking.startsAt).toISOString() },
    );
  }
}

async function updateBooking(id, userId, roles, { status }) {
  const booking = await workflowRepository.findBookingById(id);
  if (!booking) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking was not found.');
  const access = await authorizeBooking(booking, userId, roles);
  const customerTransitions = {
    pending: ['cancelled'],
    confirmed: ['cancelled'],
    in_progress: [],
    completed: [],
    cancelled: [],
  };
  const providerTransitions = {
    pending: ['confirmed', 'cancelled'],
    confirmed: ['in_progress', 'cancelled'],
    in_progress: ['completed'],
    completed: [],
    cancelled: [],
  };
  const allowed = roles.includes('admin')
    || (access.isProviderOwner && providerTransitions[booking.status].includes(status))
    || (access.isCustomerOwner && customerTransitions[booking.status].includes(status));
  if (!allowed) {
    throw new AppError(409, 'INVALID_STATUS_TRANSITION', 'Booking status transition is not allowed.');
  }

  if (status === 'cancelled') assertCancellationWindow(booking, roles, access);

  // Another booking may have taken the slot while this one was pending, so
  // the provider's confirmation re-checks the window against everything else.
  if (status === 'confirmed') {
    const quote = await workflowRepository.findQuoteById(booking.quoteId);
    await assertProviderSlot(booking.providerId, booking.startsAt, booking.endsAt, {
      excludeBookingId: booking.id,
      allowPartialAvailability: quote && quoteAllowsPartialAvailability(
        quote, booking.startsAt, booking.endsAt,
      ),
    });
  }

  // The booking, its request and its quotes change together or not at all.
  const updated = await withTransaction(async (client) => {
    if (status === 'in_progress'
      && !(await stripePaymentRepository.hasSucceededPayment(booking.id, client))) {
      throw new AppError(
        409,
        'BOOKING_PAYMENT_REQUIRED',
        'The booking must be paid before the service can start.',
      );
    }
    const result = await workflowRepository.updateBookingStatus(id, status, client);
    if (status === 'cancelled') {
      await workflowRepository.setServiceRequestStatus(
        booking.serviceRequestId,
        REQUEST_STATUS_AFTER_CANCELLATION,
        client,
      );
      await workflowRepository.closeOpenQuotesForRequest(
        booking.serviceRequestId,
        QUOTE_STATUS_AFTER_CANCELLATION,
        client,
      );
    }
    return result;
  });

  // Notify the other party: a customer's change goes to the provider and a
  // provider's change goes to the customer. An admin change notifies both.
  const providerUserId = (await providerRepository.findProviderById(booking.providerId))?.userId;
  const recipients = new Set();
  if (!access.isCustomerOwner && booking.customerId) recipients.add(booking.customerId);
  if (!access.isProviderOwner && providerUserId) recipients.add(providerUserId);
  const label = status.replace('_', ' ');
  for (const recipientId of recipients) {
    await supportRepository.createNotification(recipientId, {
      type: `booking_${status}`,
      title: `Booking ${label}`,
      body: `Booking ${booking.id} is now ${label}.`,
      metadata: { bookingId: booking.id, status, params: { bookingId: booking.id, status } },
    });
  }

  return attachLocation(updated);
}

async function requestInformation(serviceRequestId, userId, messageBody) {
  const result = await withTransaction(async (client) => {
    const provider = await getProviderForUser(userId, client);

    if (!provider) {
      throw new AppError(
        403,
        'PROVIDER_PROFILE_REQUIRED',
        'A provider profile is required.',
      );
    }

    const current = await workflowRepository.findServiceRequestById(
      serviceRequestId,
      client,
      true,
    );

    if (!current || current.providerId !== provider.id) {
      throw serviceRequestNotFound();
    }

    if (current.customerId === userId) {
      throw new AppError(
        403,
        'CANNOT_RESPOND_TO_OWN_REQUEST',
        'You cannot respond to your own service request as a provider.',
      );
    }

    if (current.status !== 'open') {
      throw new AppError(
        409,
        'REQUEST_NOT_INFORMATION_REQUESTABLE',
        'Only an open request may request more information.',
      );
    }

    const conversationResult = await supportRepository.findOrCreateRequestConversation(
      current.customerId,
      {
        providerId: provider.id,
        serviceRequestId: current.id,
        bookingId: null,
      },
      client,
    );

    const conversation = conversationResult.conversation;

    const message = await supportRepository.createMessage(
      conversation.id,
      userId,
      messageBody,
      client,
    );

    const updated = await workflowRepository.markProviderNeedsInformation(
      current.id,
      provider.id,
      client,
    );

    if (!updated) {
      throw new AppError(
        409,
        'REQUEST_NOT_INFORMATION_REQUESTABLE',
        'The service request can no longer request information.',
      );
    }

    await supportRepository.createNotification(
      current.customerId,
      {
        type: 'request_information_requested',
        title: 'More information requested',
        body: messageBody,
        metadata: {
          requestId: current.id,
          providerId: provider.id,
          conversationId: conversation.id,
          messageId: message.id,
        },
      },
      client,
    );

    return {
      response: {
        serviceRequest:
          await attachLocation(
            withoutCustomerId(
              updated,
            ),
            client,
          ),
        conversation:
          withoutConversationCustomerId(
            conversation,
          ),
        message,
      },
      delivery: {
        conversation,
        conversationCreated:
          conversationResult.created,
        message,
        recipientUserId:
          current.customerId,
      },
    };
  });

  // Live delivery starts only after the transaction has committed. The customer
  // may never have opened this conversation, so both events go to the
  // customer's personal room as well.
  const { delivery } = result;
  if (delivery.conversationCreated) {
    publishConversationCreated({
      conversation: delivery.conversation,
      recipientUserId: delivery.recipientUserId,
    });
  }
  publishMessageCreated({
    conversationId: delivery.conversation.id,
    message: delivery.message,
    recipientUserId: delivery.recipientUserId,
  });

  return result.response;
}

async function updateProviderResponse(serviceRequestId, userId, providerResponse) {
  return withTransaction(async (client) => {
    const provider = await getProviderForUser(userId, client);

    if (!provider) {
      throw new AppError(
        403,
        'PROVIDER_PROFILE_REQUIRED',
        'A provider profile is required.',
      );
    }

    if (providerResponse.status === 'pending') {
      await requireEligibleProviderForCommitment(provider.id, client);
    }

    const current = await workflowRepository.findServiceRequestById(serviceRequestId, client, true);

    if (!current || current.providerId !== provider.id) {
      throw serviceRequestNotFound();
    }

    if (current.customerId === userId) {
      throw new AppError(
        403,
        'CANNOT_RESPOND_TO_OWN_REQUEST',
        'You cannot respond to your own service request as a provider.',
      );
    }

    if (providerResponse.status === 'pending') {
      if (current.status !== 'open') {
        throw new AppError(
          409,
          'REQUEST_NOT_CONFIRMABLE',
          'Only an open request can be marked as having sufficient information.',
        );
      }

      if (current.providerResponseStatus === 'pending') {
        return attachLocation(
          withoutCustomerId(current),
          client,
        );
      }

      if (current.providerResponseStatus !== 'needs_information') {
        throw new AppError(
          409,
          'INVALID_PROVIDER_RESPONSE_TRANSITION',
          'Only a request awaiting information can return to pending.',
        );
      }

      const updated = await workflowRepository.resetProviderResponseToPending(
        serviceRequestId,
        provider.id,
        client,
      );

      if (!updated) {
        throw new AppError(
          409,
          'INVALID_PROVIDER_RESPONSE_TRANSITION',
          'The provider response status has changed.',
        );
      }

      return attachLocation(
        withoutCustomerId(updated),
        client,
      );
    }

    if (current.providerResponseStatus === 'declined') {
      return attachLocation(
        withoutCustomerId(current),
        client,
      );
    }

    if (current.status !== 'open') {
      throw new AppError(
        409,
        'REQUEST_NOT_DECLINABLE',
        'Only an open request without a quote may be declined.',
      );
    }

    const updated = await workflowRepository.updateProviderResponse(
      serviceRequestId,
      provider.id,
      providerResponse,
      client,
    );

    if (!updated) {
      throw serviceRequestNotFound();
    }

    await supportRepository.createNotification(
      current.customerId,
      {
        type: 'request_declined',
        title: 'Service request declined',
        body: 'The selected provider declined your service request.',
        metadata: {
          requestId: serviceRequestId,
          providerId: provider.id,
        },
      },
      client,
    );

    return attachLocation(
      withoutCustomerId(updated),
      client,
    );
  });
}

module.exports = {
  authorizeBooking,
  createBooking,
  createQuote,
  createServiceRequest,
  getBooking,
  getQuote,
  getServiceRequest,
  listBookings,
  listQuotes,
  listProviderQuotes,
  listServiceRequests,
  updateBooking,
  updateQuote,
  updateServiceRequest,
  updateProviderResponse,
  requestInformation,
};
