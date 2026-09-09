const searchService = require('../services/search.service');

async function search(request, response) {
  // The user is only ever taken from the verified token, never from the query.
  const result = await searchService.search(
    request.validated.query,
    request.auth?.userId ?? null,
  );

  response.status(200).json(result);
}

module.exports = { search };
