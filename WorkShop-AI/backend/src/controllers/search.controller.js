const searchService = require('../services/search.service');

async function search(request, response) {
  response.status(200).json(await searchService.search(request.validated.query));
}

module.exports = { search };
