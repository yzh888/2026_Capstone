const demandForecastService = require('../services/demand-forecast.service');

async function catalogue(_request, response) {
  response.status(200).json(await demandForecastService.getCatalogue());
}

async function forecast(request, response) {
  response.status(200).json(await demandForecastService.getForecast(request.validated.query));
}

module.exports = { catalogue, forecast };
