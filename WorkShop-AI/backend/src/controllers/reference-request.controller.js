const referenceRequestService = require('../services/reference-request.service');

async function createReferenceRequest(request, response) {
  const referenceRequest = await referenceRequestService.createReferenceRequest(
      request.validated.params.requestId,
      request.auth.userId,
      request.validated.body,
    );

  response.status(201).json({ referenceRequest });
}

async function listReferenceRequests(request, response) {
  const result = await referenceRequestService.listReferenceRequests(
      request.auth.userId,
      request.auth.roles,
      request.validated.query,
    );

  response.status(200).json(result);
}

async function getReferenceRequest(request, response) {
  const referenceRequest = await referenceRequestService.getReferenceRequest(
      request.validated.params.id,
      request.auth.userId,
      request.auth.roles,
    );

  response.status(200).json({
    referenceRequest,
  });
}

async function decideReferenceRequest(request, response) {
  const referenceRequest = await referenceRequestService.decideReferenceRequest(
      request.validated.params.id,
      request.auth.userId,
      request.validated.body.decision,
    );

  response.status(200).json({ referenceRequest });
}

async function createReferenceResponse(request, response) {
  const referenceRequest = await referenceRequestService.createReferenceResponse(
      request.validated.params.id,
      request.auth.userId,
      request.validated.body.responseText,
    );

  response.status(200).json({ referenceRequest });
}

module.exports = {
  createReferenceRequest,
  createReferenceResponse,
  decideReferenceRequest,
  getReferenceRequest,
  listReferenceRequests,
};