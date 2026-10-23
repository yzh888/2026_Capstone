const feedbackService = require('../services/feedback.service');

async function createFeedback(request, response) {
  const feedback = await feedbackService.createFeedback(
    request.auth.userId,
    request.validated.body,
  );

  response.status(201).json({ feedback });
}

async function listMyFeedback(request, response) {
  const result = await feedbackService.listMyFeedback(
    request.auth.userId,
    request.validated.query,
  );

  response.status(200).json(result);
}

async function listAdminFeedback(request, response) {
  const result = await feedbackService.listAdminFeedback(
    request.auth.userId,
    request.validated.query,
  );

  response.status(200).json(result);
}

async function updateAdminFeedback(request, response) {
  const feedback = await feedbackService.updateAdminFeedback(
    request.auth.userId,
    request.validated.params.feedbackId,
    request.validated.body,
  );

  response.status(200).json({ feedback });
}

module.exports = {
  createFeedback,
  listAdminFeedback,
  listMyFeedback,
  updateAdminFeedback,
};
