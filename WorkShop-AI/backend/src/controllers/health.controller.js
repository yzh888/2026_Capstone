function getHealth(_request, response) {
  response.status(200).json({
    status: 'ok',
    service: 'workshop-ai-api',
    apiVersion: 'v1',
  });
}

module.exports = { getHealth };

