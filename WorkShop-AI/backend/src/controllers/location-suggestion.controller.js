const locationSuggestionService =
  require(
    '../services/location-suggestion.service',
  );

async function listSuggestions(
  request,
  response,
) {
  const result =
    await locationSuggestionService
      .suggestLocations(
        request.validated.query,
      );

  response.status(200).json(result);
}

module.exports = {
  listSuggestions,
};