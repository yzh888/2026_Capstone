const fs = require('node:fs/promises');
const marketplaceRepository = require('../repositories/marketplace.repository');
const portfolioRepository = require('../repositories/portfolio.repository');
const providerRepository = require('../repositories/provider.repository');
const { AppError } = require('../utils/app-error');
const { absolutePathFor, toPublicUrl } = require('../config/storage');

// Storage keys are an internal detail: responses expose resolved URLs only.
function toPublicItem(item) {
  if (!item) return null;
  return {
    id: item.id,
    providerId: item.providerId,
    serviceId: item.serviceId,
    mediaType: item.mediaType,
    mediaUrl: toPublicUrl(item.mediaStorageKey),
    thumbnailUrl: toPublicUrl(item.thumbnailStorageKey),
    caption: item.caption,
    sortOrder: item.sortOrder,
    isPublic: item.isPublic,
    originalFilename: item.originalFilename,
    mimeType: item.mimeType,
    sizeBytes: item.sizeBytes,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

async function discard(storageKey) {
  try {
    await fs.unlink(absolutePathFor(storageKey));
  } catch (_error) {
    // Best-effort cleanup: never mask the original failure.
  }
}

async function assertProviderOwnership(providerId, userId, roles) {
  const provider = await providerRepository.findProviderById(providerId);
  if (!provider) {
    throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider profile was not found.');
  }
  if (provider.userId !== userId && !roles.includes('admin')) {
    throw new AppError(403, 'FORBIDDEN', 'You cannot modify another provider portfolio.');
  }
  return provider;
}

async function addPortfolioItem(providerId, userId, roles, file, body) {
  if (!file) {
    throw new AppError(400, 'FILE_REQUIRED', 'A file must be uploaded in the "file" field.');
  }

  try {
    await assertProviderOwnership(providerId, userId, roles);

    // Validate the link before inserting: a bad reference would otherwise
    // surface as a foreign key violation (500), and an unchecked one would
    // let a provider attach media to somebody else's service.
    if (body.serviceId) {
      const service = await marketplaceRepository.findServiceById(body.serviceId);
      if (!service || service.providerId !== providerId) {
        throw new AppError(
          400,
          'INVALID_SERVICE',
          'The service does not exist or does not belong to this provider.',
        );
      }
    }

    const item = await portfolioRepository.createPortfolioItem(providerId, {
      serviceId: body.serviceId,
      mediaType: 'image',
      mediaStorageKey: file.storageKey,
      caption: body.caption,
      sortOrder: body.sortOrder,
      originalFilename: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
    });

    return toPublicItem(item);
  } catch (error) {
    // The file is already on disk by the time we get here; do not leave it orphaned.
    await discard(file.storageKey);
    throw error;
  }
}

async function listPortfolio(providerId, query) {
  const provider = await providerRepository.findPublicProviderById(providerId);
  if (!provider) {
    throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider profile was not found.');
  }

  const { items, total } = await portfolioRepository.listPortfolioByProvider(providerId, {
    page: query.page,
    limit: query.limit,
    publicOnly: true,
  });

  return {
    items: items.map(toPublicItem),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit) || 1,
    },
  };
}

async function removePortfolioItem(providerId, itemId, userId, roles) {
  await assertProviderOwnership(providerId, userId, roles);

  const existing = await portfolioRepository.findPortfolioItemById(itemId);
  if (!existing || existing.providerId !== providerId) {
    throw new AppError(404, 'PORTFOLIO_ITEM_NOT_FOUND', 'Portfolio item was not found.');
  }

  const deleted = await portfolioRepository.deletePortfolioItem(itemId);
  // Row is gone; the file is now unreachable either way.
  await discard(deleted.mediaStorageKey);
  if (deleted.thumbnailStorageKey) {
    await discard(deleted.thumbnailStorageKey);
  }
}

module.exports = { addPortfolioItem, listPortfolio, removePortfolioItem, toPublicItem };
