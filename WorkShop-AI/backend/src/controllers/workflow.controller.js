const workflowService = require('../services/workflow.service');

async function createServiceRequest(request, response) {
  // 201 for a request this call created, 200 when an idempotency key replayed
  // an earlier submission.
  const { serviceRequest, replayed } = await workflowService.createServiceRequest(
    request.auth.userId,
    request.validated.body,
  );
  response.status(replayed ? 200 : 201).json({ serviceRequest });
}

async function listServiceRequests(request, response) {
  response.status(200).json(await workflowService.listServiceRequests(
    request.auth.userId,
    request.auth.roles,
    request.validated.query,
  ));
}

async function getServiceRequest(request, response) {
  const serviceRequest = await workflowService.getServiceRequest(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
  );
  response.status(200).json({ serviceRequest });
}

async function updateServiceRequest(request, response) {
  const serviceRequest = await workflowService.updateServiceRequest(
    request.validated.params.id,
    request.auth.userId,
    request.validated.body,
  );
  response.status(200).json({ serviceRequest });
}

async function createQuote(request, response) {
  const quote = await workflowService.createQuote(
    request.validated.params.requestId,
    request.auth.userId,
    request.validated.body,
  );
  response.status(201).json({ quote });
}

async function listQuotes(request, response) {
  response.status(200).json(await workflowService.listQuotes(
    request.validated.params.requestId,
    request.auth.userId,
    request.auth.roles,
    request.validated.query,
  ));
}

async function listProviderQuotes(request, response) {
  response.status(200).json(
    await workflowService.listProviderQuotes(
      request.auth.userId,
      request.validated.query,
    ),
  );
}

async function getQuote(request, response) {
  const quote = await workflowService.getQuote(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
  );
  response.status(200).json({ quote });
}

async function updateQuote(request, response) {
  const quote = await workflowService.updateQuote(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
    request.validated.body,
  );
  response.status(200).json({ quote });
}

async function createBooking(request, response) {
  const booking = await workflowService.createBooking(request.auth.userId, request.validated.body);
  response.status(201).json({ booking });
}

async function listBookings(request, response) {
  response.status(200).json(await workflowService.listBookings(
    request.auth.userId,
    request.auth.roles,
    request.validated.query,
  ));
}

async function getBooking(request, response) {
  const booking = await workflowService.getBooking(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
  );
  response.status(200).json({ booking });
}

async function updateBooking(request, response) {
  const booking = await workflowService.updateBooking(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
    request.validated.body,
  );
  response.status(200).json({ booking });
}

async function requestInformation(request, response) {
  const result = await workflowService.requestInformation(
    request.validated.params.id,
    request.auth.userId,
    request.validated.body.message,
  );

  response.status(201).json(result);
}

async function updateProviderResponse(request, response) {
  const serviceRequest = await workflowService.updateProviderResponse(
      request.validated.params.id,
      request.auth.userId,
      request.validated.body,
    );

  response.status(200).json({
    serviceRequest,
  });
}

module.exports = {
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
