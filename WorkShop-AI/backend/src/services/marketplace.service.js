const { withTransaction } = require('../config/database');
const marketplaceRepository = require('../repositories/marketplace.repository');
const providerRepository = require('../repositories/provider.repository');
const { AppError } = require('../utils/app-error');
const { paginationMeta } = require('../validators/common.validators');
const { recordInteraction } = require('./interaction.service');
const locationSuggestionService = require('./location-suggestion.service');
const pricingDeclarationRepository = require('../pricing/declaration.repository');
const { declarationDetails } = require('../pricing/service-pricing');

async function requireProviderProfile(userId) {
  const provider = await providerRepository.findProviderByUserId(userId);
  if (!provider) {
    throw new AppError(403, 'PROVIDER_PROFILE_REQUIRED', 'A provider profile is required.');
  }
  return provider;
}

async function requireOwnedProvider(providerId, userId, roles) {
  const provider = await providerRepository.findProviderById(providerId);
  if (!provider) {
    throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider profile was not found.');
  }
  if (provider.userId !== userId && !roles.includes('admin')) {
    throw new AppError(403, 'FORBIDDEN', 'You cannot modify another provider resource.');
  }
  return provider;
}

async function withLockedProvider(providerId, work) {
  return withTransaction(async (client) => {
    const provider = await providerRepository.lockProviderById(client, providerId);
    if (!provider) {
      throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider profile was not found.');
    }
    return work(provider, client);
  });
}

async function requireProviderMayOffer(provider, client) {
  if (provider.operationalStatus !== 'active') {
    throw new AppError(
      409,
      'PROVIDER_SUSPENDED',
      'Provider operations are suspended.',
    );
  }

  const eligible = await providerRepository.findPublicProviderById(provider.id, client);
  if (!eligible) {
    throw new AppError(
      409,
      'PROVIDER_NOT_ELIGIBLE',
      'Provider is not eligible for new business.',
    );
  }
}

async function requireCategory(categoryId, client) {
  const category = await marketplaceRepository.findAvailableCategoryById(categoryId, client);
  if (!category) {
    throw new AppError(400, 'INVALID_CATEGORY', 'Category or one of its parents is inactive.');
  }
  return category;
}

async function requireLocation(locationId) {
  const location = await marketplaceRepository.findPublicLocationById(
    locationId,
  );

  if (!location) {
    throw new AppError(
      400,
      'INVALID_LOCATION',
      'Location does not exist or is not a public location.',
    );
  }

  return location;
}

function hasValidCoordinates(location) {
  return Number.isFinite(location?.latitude)
    && Number.isFinite(location?.longitude)
    && location.latitude >= -90
    && location.latitude <= 90
    && location.longitude >= -180
    && location.longitude <= 180;
}

// Distance search and both recommendation paths silently skip a service area
// whose location has no coordinates, so such an area must never be created.
function requireServiceAreaCoordinates(location) {
  if (!hasValidCoordinates(location)) {
    throw new AppError(
      400,
      'LOCATION_COORDINATES_REQUIRED',
      'A service area needs a location with valid coordinates. Select the area again from location suggestions.',
    );
  }
}

async function requireServiceAreaLocation(locationId, client) {
  const location = await marketplaceRepository.lockPublicLocationById(
    client,
    locationId,
    'share',
  );

  if (!location) {
    throw new AppError(
      400,
      'INVALID_LOCATION',
      'Location does not exist or is not a public location.',
    );
  }

  requireServiceAreaCoordinates(location);
  return location;
}

async function persistServiceAreaLocation(selectedLocation, client) {
  const result = await marketplaceRepository.createOrFindPublicGeocodedLocation(
    selectedLocation,
    client,
  );

  if (!result.location) {
    throw new AppError(
      500,
      'LOCATION_PERSISTENCE_FAILED',
      'The selected location could not be saved.',
    );
  }

  requireServiceAreaCoordinates(result.location);
  return result.location;
}

async function listCategories(query) {
  const result = await marketplaceRepository.listCategories({
    ...query,
    active: query.active ?? true,
  });
  return { categories: result.items, pagination: paginationMeta(query, result.total) };
}

async function getCategory(id) {
  const category = await marketplaceRepository.findAvailableCategoryById(id);
  if (!category) throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category was not found.');
  return category;
}

async function createService(userId, service) {
  const provider = await requireProviderProfile(userId);

  return withLockedProvider(provider.id, async (lockedProvider, client) => {
    const { pricing, ...serviceFields } = service;
    if (serviceFields.status === 'active') {
      await requireProviderMayOffer(lockedProvider, client);
    }
    const category = await requireCategory(serviceFields.categoryId, client);
    const created = await marketplaceRepository.createService(client, provider.id, serviceFields);
    if (pricing) {
      await pricingDeclarationRepository.declare('service', {
        id: created.id,
        category_id: created.categoryId,
        amount_minor: String(created.priceMinor),
        currency: created.currency,
      }, userId, declarationDetails(category, created.currency, pricing), client);
    }
    return created;
  });
}

async function listServices(query, auth) {
  const effectiveQuery = { ...query, status: query.status || 'active' };

  if (effectiveQuery.status !== 'active') {
    if (!auth) {
      throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'Authentication is required.');
    }

    if (!auth.roles.includes('admin')) {
      if (!auth.roles.includes('provider')) {
        throw new AppError(403, 'FORBIDDEN', 'Only providers may view unpublished services.');
      }

      const provider = await providerRepository.findProviderByUserId(auth.userId);
      if (!provider) {
        throw new AppError(403, 'PROVIDER_PROFILE_REQUIRED', 'A provider profile is required.');
      }
      if (query.providerId && query.providerId !== provider.id) {
        throw new AppError(403, 'FORBIDDEN', 'You cannot view another provider\'s unpublished services.');
      }
      effectiveQuery.providerId = provider.id;
    }
  }

  const result = await marketplaceRepository.listServices({
    ...effectiveQuery,
    publicOnly: effectiveQuery.status === 'active',
  });
  return { services: result.items, pagination: paginationMeta(query, result.total) };
}

async function getService(id, auth) {
  let service = await marketplaceRepository.findPublicServiceById(id);

  if (!service) {
    const historicalService = await marketplaceRepository.findServiceById(id);
    if (!historicalService) {
      throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service was not found.');
    }

    const isAdmin = auth?.roles.includes('admin');
    const provider = auth?.roles.includes('provider')
      ? await providerRepository.findProviderByUserId(auth.userId)
      : null;

    if (!isAdmin && provider?.id !== historicalService.providerId) {
      throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service was not found.');
    }

    service = historicalService;
  }

  await recordInteraction({
    userId: auth?.userId,
    type: 'view_service',
    providerId: service.providerId,
    serviceId: service.id,
    categoryId: service.categoryId,
  });
  return service;
}

async function updateService(id, userId, roles, changes) {
  const service = await marketplaceRepository.findServiceById(id);
  if (!service) throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service was not found.');
  await requireOwnedProvider(service.providerId, userId, roles);

  return withLockedProvider(service.providerId, async (provider, client) => {
    const { pricing, ...serviceChanges } = changes;
    const current = await marketplaceRepository.lockServiceById(client, id);
    if (!current) {
      throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service was not found.');
    }

    const nextStatus = serviceChanges.status ?? current.status;
    if (current.adminRemovedAt && nextStatus !== 'inactive') {
      throw new AppError(
        409,
        'SERVICE_ADMIN_REMOVED',
        'An administrator removed this service; it cannot be reactivated.',
      );
    }
    if (nextStatus === 'active') {
      await requireProviderMayOffer(provider, client);
    }
    let category;
    if (serviceChanges.categoryId || pricing || (current.status !== 'active' && nextStatus === 'active')) {
      category = await requireCategory(serviceChanges.categoryId ?? current.categoryId, client);
    }

    const updated = Object.keys(serviceChanges).length
      ? await marketplaceRepository.updateService(id, serviceChanges, client)
      : current;
    if (!updated) {
      throw new AppError(
        409,
        'SERVICE_ADMIN_REMOVED',
        'An administrator removed this service; it cannot be reactivated.',
      );
    }
    if (pricing) {
      await pricingDeclarationRepository.declare('service', {
        id: updated.id,
        category_id: updated.categoryId,
        amount_minor: String(updated.priceMinor),
        currency: updated.currency,
      }, userId, declarationDetails(category, updated.currency, pricing), client);
    }
    return updated;
  });
}

async function deactivateService(id, userId, roles) {
  return updateService(id, userId, roles, { status: 'inactive' });
}

async function createLocation(location, roles = []) {
  // Rows created here are listed publicly. Only an administrator may attach
  // street-level text, so a provider cannot publish a private address.
  if (
    !roles.includes('admin')
    && location.address !== undefined
    && location.address !== null
  ) {
    throw new AppError(
      400,
      'LOCATION_ADDRESS_NOT_ALLOWED',
      'Only administrators can set an address on a shared public location.',
    );
  }

  return marketplaceRepository.createLocation(location);
}

async function resolveLocationSelection(userId, selectionToken) {
  const selectedLocation = locationSuggestionService
      .resolveLocationSelectionToken(
        selectionToken,
      );

  const result = await marketplaceRepository
      .createOrFindPrivateLocation(
        userId,
        selectedLocation,
      );

  if (!result.location) {
    throw new AppError(
      500,
      'LOCATION_PERSISTENCE_FAILED',
      'The selected location could not be saved.',
    );
  }
  return result;
}

async function listLocations(query) {
  const result = await marketplaceRepository.listLocations(query);
  return { locations: result.items, pagination: paginationMeta(query, result.total) };
}

async function getLocation(id) {
  const location = await marketplaceRepository.findPublicLocationById(id);
  if (!location) {
    throw new AppError(
      404,
      'LOCATION_NOT_FOUND',
      'Location was not found.',
    );
  }
  return location;
}

async function updateLocation(id, changes) {
  return withTransaction(async (client) => {
    const current = await marketplaceRepository.lockPublicLocationById(client, id, 'update');
    if (!current) {
      throw new AppError(
        404,
        'LOCATION_NOT_FOUND',
        'Location was not found.',
      );
    }
    const merged = { ...current, ...changes };
    const paired = (merged.latitude === null) === (merged.longitude === null);
    if (!paired) {
      throw new AppError(400, 'INVALID_COORDINATES', 'Latitude and longitude must be supplied together.');
    }
    const clearsCoordinates = changes.latitude === null || changes.longitude === null;
    if (clearsCoordinates && await marketplaceRepository.isLocationUsedByServiceArea(id, client)) {
      throw new AppError(
        409,
        'LOCATION_IN_USE',
        'Coordinates cannot be removed from a location used by a provider service area.',
      );
    }
    return marketplaceRepository.updateLocation(id, changes, client);
  });
}

async function createServiceArea(providerId, userId, roles, area) {
  await requireOwnedProvider(providerId, userId, roles);

  // Token verification is pure and runs before any database write. The
  // verified selection never carries address text.
  const selectedLocation = area.selectionToken
    ? locationSuggestionService.resolveServiceAreaSelectionToken(area.selectionToken)
    : null;

  try {
    return await withLockedProvider(providerId, async (provider, client) => {
      // An existing location keeps its original precedence: an invalid
      // location is reported before provider eligibility.
      const existingLocation = selectedLocation
        ? null
        : await requireServiceAreaLocation(area.locationId, client);

      await requireProviderMayOffer(provider, client);

      const location = existingLocation
        ?? await persistServiceAreaLocation(selectedLocation, client);

      const serviceArea = await marketplaceRepository.createServiceArea(
        providerId,
        { locationId: location.id, radiusKm: area.radiusKm },
        client,
      );

      return {
        ...serviceArea,
        location: {
          countryCode: location.countryCode,
          city: location.city,
          district: location.district,
        },
      };
    });
  } catch (error) {
    if (error?.code === '23505' && error.constraint === 'provider_service_areas_pair_unique') {
      throw new AppError(409, 'SERVICE_AREA_EXISTS', 'This location is already a provider service area.');
    }
    throw error;
  }
}

async function listServiceAreas(providerId, query) {
  const provider = await providerRepository.findPublicProviderById(providerId);
  if (!provider) throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider profile was not found.');
  const result = await marketplaceRepository.listServiceAreas(providerId, query);
  return { serviceAreas: result.items, pagination: paginationMeta(query, result.total) };
}

async function updateServiceArea(id, userId, roles, changes) {
  const area = await marketplaceRepository.findServiceAreaById(id);
  if (!area) throw new AppError(404, 'SERVICE_AREA_NOT_FOUND', 'Service area was not found.');
  await requireOwnedProvider(area.providerId, userId, roles);

  return withLockedProvider(area.providerId, async (provider, client) => {
    const current = await marketplaceRepository.findServiceAreaById(id, client);
    if (!current) {
      throw new AppError(404, 'SERVICE_AREA_NOT_FOUND', 'Service area was not found.');
    }
    if (changes.radiusKm > current.radiusKm) {
      await requireProviderMayOffer(provider, client);
    }
    return marketplaceRepository.updateServiceArea(id, changes, client);
  });
}

async function deleteServiceArea(id, userId, roles) {
  const area = await marketplaceRepository.findServiceAreaById(id);
  if (!area) throw new AppError(404, 'SERVICE_AREA_NOT_FOUND', 'Service area was not found.');
  await requireOwnedProvider(area.providerId, userId, roles);
  await marketplaceRepository.deleteServiceArea(id);
}

async function createAvailability(providerId, userId, roles, availability) {
  await requireOwnedProvider(providerId, userId, roles);

  return withLockedProvider(providerId, async (provider, client) => {
    if (availability.isAvailable !== false) {
      await requireProviderMayOffer(provider, client);
    }
    return marketplaceRepository.createAvailability(providerId, availability, client);
  });
}

async function listAvailability(providerId, query) {
  const provider = await providerRepository.findPublicProviderById(providerId);
  if (!provider) throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider profile was not found.');
  const result = await marketplaceRepository.listAvailability(providerId, query);
  return { availability: result.items, pagination: paginationMeta(query, result.total) };
}

async function updateAvailability(id, userId, roles, changes) {
  const availability = await marketplaceRepository.findAvailabilityById(id);
  if (!availability) {
    throw new AppError(404, 'AVAILABILITY_NOT_FOUND', 'Availability window was not found.');
  }
  await requireOwnedProvider(availability.providerId, userId, roles);

  return withLockedProvider(availability.providerId, async (provider, client) => {
    const current = await marketplaceRepository.findAvailabilityById(id, client);
    if (!current) {
      throw new AppError(404, 'AVAILABILITY_NOT_FOUND', 'Availability window was not found.');
    }

    const merged = { ...current, ...changes };
    if (merged.endTime <= merged.startTime) {
      throw new AppError(400, 'INVALID_TIME_WINDOW', 'End time must be later than start time.');
    }
    if (merged.validFrom && merged.validUntil && merged.validUntil < merged.validFrom) {
      throw new AppError(400, 'INVALID_DATE_WINDOW', 'Valid-until must not be earlier than valid-from.');
    }

    if (merged.isAvailable) {
      await requireProviderMayOffer(provider, client);
    }
    return marketplaceRepository.updateAvailability(id, changes, client);
  });
}

async function deleteAvailability(id, userId, roles) {
  const availability = await marketplaceRepository.findAvailabilityById(id);
  if (!availability) {
    throw new AppError(404, 'AVAILABILITY_NOT_FOUND', 'Availability window was not found.');
  }
  await requireOwnedProvider(availability.providerId, userId, roles);
  await marketplaceRepository.deleteAvailability(id);
}

module.exports = {
  createAvailability,
  createLocation,
  createService,
  createServiceArea,
  deactivateService,
  deleteAvailability,
  deleteServiceArea,
  getCategory,
  getLocation,
  getService,
  listAvailability,
  listCategories,
  listLocations,
  listServiceAreas,
  listServices,
  requireLocation,
  resolveLocationSelection,
  updateAvailability,
  updateLocation,
  updateService,
  updateServiceArea,
};
