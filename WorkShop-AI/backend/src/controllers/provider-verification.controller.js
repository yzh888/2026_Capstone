const verificationService = require(
  '../services/provider-verification.service',
);

async function submitProviderVerification(request, response) {
  const submission =
    await verificationService.submitProviderVerification(
      request.auth.userId,
      request.validated.body,
    );

  response.status(201).json({ submission });
}

async function listProviderSubmissions(request, response) {
  const result =
    await verificationService.listProviderSubmissions(
      request.auth.userId,
      request.validated.query,
    );

  response.status(200).json(result);
}

async function listAdminSubmissions(request, response) {
  const result =
    await verificationService.listAdminSubmissions(
      request.auth.userId,
      request.validated.query,
    );

  response.status(200).json(result);
}

async function getAdminSubmission(request, response) {
  const submission =
    await verificationService.getAdminSubmission(
      request.auth.userId,
      request.validated.params.submissionId,
    );

  response.status(200).json({ submission });
}

async function decideProviderVerification(request, response) {
  const submission =
    await verificationService.decideProviderVerification(
      request.auth.userId,
      request.validated.params.submissionId,
      request.validated.body,
    );

  response.status(200).json({ submission });
}

module.exports = {
  decideProviderVerification,
  getAdminSubmission,
  listAdminSubmissions,
  listProviderSubmissions,
  submitProviderVerification,
};