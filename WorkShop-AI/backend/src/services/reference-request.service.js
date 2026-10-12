const { withTransaction } = require('../config/database');
const referenceRequestRepository = require('../repositories/reference-request.repository');
const { createNotification, NOTIFICATION_TYPES } = require('./notification.service');
const workflowRepository = require('../repositories/workflow.repository');
const { AppError } = require('../utils/app-error');
const { paginationMeta } = require('../validators/common.validators');

const MAX_REFERENCE_REQUESTS_PER_SERVICE_REQUEST = 3;
const REFERENCE_REQUEST_ALLOWED_SERVICE_REQUEST_STATUSES = ['open', 'quoted'];

function referenceRequestNotFound() {
  return new AppError(
    404,
    'REFERENCE_REQUEST_NOT_FOUND',
    'Reference request was not found.',
  );
}

function sanitizeReferenceRequest(referenceRequest, userId, roles = [],) {
  const isRequester = referenceRequest.requesterCustomerId === userId;
  const isAdmin = roles.includes('admin');

  return {
    id: referenceRequest.id,
    providerId: referenceRequest.providerId,
    serviceRequestId:
      isRequester || isAdmin
        ? referenceRequest.serviceRequestId
        : undefined,
    requestMessage: referenceRequest.requestMessage,
    responseText: referenceRequest.responseText,
    status: referenceRequest.status,
    decisionAt: referenceRequest.decisionAt,
    answeredAt: referenceRequest.answeredAt,
    createdAt: referenceRequest.createdAt,
    updatedAt: referenceRequest.updatedAt,
  };
}

async function createReferenceRequest(serviceRequestId, requesterCustomerId, input) {
  try {
    return await withTransaction(async (client) => {
      const serviceRequest = await workflowRepository.findServiceRequestById(
          serviceRequestId,
          client,
          true,
        );

      if (!serviceRequest) {
        throw new AppError(
          404,
          'SERVICE_REQUEST_NOT_FOUND',
          'Service request was not found.',
        );
      }

      if (serviceRequest.customerId !== requesterCustomerId) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'You cannot request references for this service request.',
        );
      }

      if (!REFERENCE_REQUEST_ALLOWED_SERVICE_REQUEST_STATUSES.includes(serviceRequest.status)) {
        throw new AppError(
          409,
          'REFERENCE_REQUEST_NOT_ALLOWED',
          'References may only be requested before booking.',
        );
      }

      if (!serviceRequest.providerId) {
        throw new AppError(
          409,
          'REFERENCE_REQUEST_PROVIDER_REQUIRED',
          'The service request must be addressed to a provider.',
        );
      }

      const existingRequestCount = await referenceRequestRepository
          .countReferenceRequestsForServiceRequest(
            serviceRequestId,
            client,
          );

      if (existingRequestCount >= MAX_REFERENCE_REQUESTS_PER_SERVICE_REQUEST) {
        throw new AppError(
          409,
          'REFERENCE_REQUEST_LIMIT_REACHED',
          'This service request has reached its reference request limit.',
        );
      }

      const candidate = await referenceRequestRepository
          .findEligibleReferenceCustomer(
            serviceRequest.providerId,
            requesterCustomerId,
            serviceRequestId,
            client,
          );

      if (!candidate) {
        throw new AppError(
          409,
          'NO_REFERENCE_CUSTOMER_AVAILABLE',
          'No eligible previous customer is currently available.',
        );
      }

      const referenceRequest = await referenceRequestRepository
          .createReferenceRequest(
            {
              serviceRequestId,
              providerId: serviceRequest.providerId,
              requesterCustomerId,
              referenceCustomerId:
                candidate.referenceCustomerId,
              referenceBookingId:
                candidate.referenceBookingId,
              requestMessage: input.message ?? null,
            },
            client,
          );

      await createNotification(
        candidate.referenceCustomerId,
        NOTIFICATION_TYPES.REFERENCE_REQUEST_RECEIVED,
        {
          metadata: {
            referenceRequestId: referenceRequest.id,
            providerId: referenceRequest.providerId,
          },
          dedupeKey:
            `reference_request_received:${referenceRequest.id}`,
        },
        client,
      );

      return sanitizeReferenceRequest(referenceRequest, requesterCustomerId);
    });
  } catch (error) {
    if (error?.code === '23505' && error.constraint === 'customer_reference_requests_request_customer_unique') {
      throw new AppError(
        409,
        'REFERENCE_REQUEST_EXISTS',
        'This previous customer has already been requested for this service request.',
      );
    }

    throw error;
  }
}

async function listReferenceRequests(userId, roles, query) {
  const result = await referenceRequestRepository.listReferenceRequests(
      userId,
      query,
    );

  return {
    referenceRequests: result.items.map(
      (referenceRequest) =>
        sanitizeReferenceRequest(
          referenceRequest,
          userId,
          roles,
        ),
    ),
    pagination: paginationMeta(
      query,
      result.total,
    ),
  };
}

async function getReferenceRequest(id, userId, roles,) {
  const referenceRequest = await referenceRequestRepository
      .findReferenceRequestById(id);

  if (!referenceRequest) {
    throw referenceRequestNotFound();
  }

  const isRequester = referenceRequest.requesterCustomerId === userId;
  const isReferenceCustomer = referenceRequest.referenceCustomerId === userId;
  const isAdmin = roles.includes('admin');

  if (!isRequester && !isReferenceCustomer && !isAdmin) {
    throw referenceRequestNotFound();
  }

  return sanitizeReferenceRequest(
    referenceRequest,
    userId,
    roles,
  );
}

async function decideReferenceRequest(id, userId, decision) {
  if (decision !== 'accepted' && decision !== 'declined') {
    throw new AppError(
      400,
      'INVALID_REFERENCE_DECISION',
      'Reference decision must be accepted or declined.',
    );
  }

  return withTransaction(async (client) => {
    const current = await referenceRequestRepository
        .findReferenceRequestById(
          id,
          client,
          true,
        );

    if (!current) {
      throw referenceRequestNotFound();
    }

    if (current.referenceCustomerId !== userId) {
      throw referenceRequestNotFound();
    }

    if (current.status !== 'pending') {
      throw new AppError(
        409,
        'INVALID_REFERENCE_REQUEST_TRANSITION',
        'The reference request can no longer be accepted or declined.',
      );
    }

    const updated = await referenceRequestRepository
        .updateReferenceDecision(
          id,
          userId,
          decision,
          client,
        );

    if (!updated) {
      throw new AppError(
        409,
        'INVALID_REFERENCE_REQUEST_TRANSITION',
        'The reference request status has changed.',
      );
    }

    const accepted = decision === 'accepted';

    const notificationType = accepted
      ? NOTIFICATION_TYPES.REFERENCE_REQUEST_ACCEPTED
      : NOTIFICATION_TYPES.REFERENCE_REQUEST_DECLINED;

    await createNotification(
      current.requesterCustomerId,
      notificationType,
      {
        metadata: {
          referenceRequestId: updated.id,
          providerId: updated.providerId,
        },
        dedupeKey: `${notificationType}:${updated.id}`,
      },
      client,
    );

    return sanitizeReferenceRequest(
      updated,
      userId,
    );
  });
}

async function createReferenceResponse(id, userId, responseText) {
  return withTransaction(async (client) => {
    const current = await referenceRequestRepository
        .findReferenceRequestById(
          id,
          client,
          true,
        );

    if (!current) {
      throw referenceRequestNotFound();
    }

    if (current.referenceCustomerId !== userId) {
      throw referenceRequestNotFound();
    }

    if (current.status !== 'accepted') {
      throw new AppError(
        409,
        'REFERENCE_RESPONSE_NOT_ALLOWED',
        'A response may only be submitted for an accepted reference request.',
      );
    }

    const updated = await referenceRequestRepository
        .createReferenceResponse(
          id,
          userId,
          responseText,
          client,
        );

    if (!updated) {
      throw new AppError(
        409,
        'INVALID_REFERENCE_REQUEST_TRANSITION',
        'The reference request status has changed.',
      );
    }

    await createNotification(
      current.requesterCustomerId,
      NOTIFICATION_TYPES.REFERENCE_RESPONSE_RECEIVED,
      {
        metadata: {
          referenceRequestId: updated.id,
          providerId: updated.providerId,
        },
        dedupeKey:
          `reference_response_received:${updated.id}`,
      },
      client,
    );

    return sanitizeReferenceRequest(
      updated,
      userId,
    );
  });
}

module.exports = {
  createReferenceRequest,
  createReferenceResponse,
  decideReferenceRequest,
  getReferenceRequest,
  listReferenceRequests,
};