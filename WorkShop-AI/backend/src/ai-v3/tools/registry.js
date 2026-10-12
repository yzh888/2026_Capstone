const { toolArgumentSchemas, modelToolArgumentSchemas } = require('../schemas/tool-arguments.schemas');
const { toolTtlMs } = require('../schemas/tool-results.schemas');
const handlers = {
  get_service_categories: require('./get-service-categories').getServiceCategories,
  resolve_location: require('./resolve-location').resolveLocation,
  update_task_state: require('./update-task-state').updateTaskState,
  search_providers: require('./search-providers').searchProviders,
  get_provider_details: require('./get-provider-details').getProviderDetails,
  check_provider_availability: require('./check-provider-availability').checkProviderAvailability,
};
const registry = Object.freeze(Object.fromEntries(Object.entries(handlers).map(([name, handler]) =>
  [name, Object.freeze({ name, handler, arguments: toolArgumentSchemas[name], modelArguments: modelToolArgumentSchemas[name], version: 'ai-v3-tools-v1',
    ttl_ms: toolTtlMs[name] })])));
module.exports = { registry };
