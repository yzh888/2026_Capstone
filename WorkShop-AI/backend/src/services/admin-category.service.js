const { withTransaction } = require('../config/database');
const marketplaceRepository = require('../repositories/marketplace.repository');
const userRepository = require('../repositories/user.repository');
const { AppError } = require('../utils/app-error');
const { paginationMeta } = require('../validators/common.validators');

async function requireCurrentAdmin(adminUserId, client) {
  const admin = await userRepository.findAuthStateById(adminUserId, client);
  if (
    !admin
    || admin.accountStatus !== 'active'
    || !admin.roles.includes('admin')
  ) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'An active administrator account is required.',
    );
  }
}

function categoryNotFound() {
  return new AppError(404, 'CATEGORY_NOT_FOUND', 'Category was not found.');
}

function rethrowCategoryConflict(error) {
  if (
    error?.code === '23505'
    && ['categories_name_unique', 'categories_slug_unique'].includes(error.constraint)
  ) {
    throw new AppError(
      409,
      'CATEGORY_ALREADY_EXISTS',
      'A category with this name or slug already exists.',
    );
  }
  throw error;
}

async function requireParentCategory(parentId, client) {
  if (parentId === null || parentId === undefined) return;
  const parent = await marketplaceRepository.findCategoryById(parentId, client);
  if (!parent) {
    throw new AppError(
      400,
      'INVALID_PARENT_CATEGORY',
      'Parent category was not found.',
    );
  }
}

async function listAdminCategories(adminUserId, query) {
  await requireCurrentAdmin(adminUserId);
  const result = await marketplaceRepository.listAdminCategories(query);
  return {
    categories: result.items,
    pagination: paginationMeta(query, result.total),
  };
}

async function getAdminCategory(adminUserId, categoryId) {
  await requireCurrentAdmin(adminUserId);
  const category = await marketplaceRepository.findCategoryById(categoryId);
  if (!category) throw categoryNotFound();
  return category;
}

async function createAdminCategory(adminUserId, details) {
  try {
    return await withTransaction(async (client) => {
      await requireCurrentAdmin(adminUserId, client);
      // Serialize category hierarchy edits, including concurrent reparenting.
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('workshop_ai_category_management'))",
      );
      await requireParentCategory(details.parentId, client);
      return marketplaceRepository.createCategory(client, details);
    });
  } catch (error) {
    rethrowCategoryConflict(error);
  }
}

async function updateAdminCategory(adminUserId, categoryId, changes) {
  if (!changes || Object.keys(changes).length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed.');
  }

  try {
    return await withTransaction(async (client) => {
      await requireCurrentAdmin(adminUserId, client);
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('workshop_ai_category_management'))",
      );

      const current = await marketplaceRepository.lockCategoryById(
        client,
        categoryId,
      );
      if (!current) throw categoryNotFound();

      if (
        changes.parentId !== undefined
        && changes.parentId !== null
        && changes.parentId !== current.parentId
      ) {
        await requireParentCategory(changes.parentId, client);
        const wouldCycle = await marketplaceRepository.wouldCreateCategoryCycle(
          categoryId,
          changes.parentId,
          client,
        );
        if (wouldCycle) {
          throw new AppError(
            400,
            'CATEGORY_PARENT_CYCLE',
            'A category cannot become its own descendant.',
          );
        }
      }

      const effectiveChanges = Object.fromEntries(
        Object.entries(changes).filter(
          ([field, value]) => value !== current[field],
        ),
      );
      if (Object.keys(effectiveChanges).length === 0) return current;
      const updated = await marketplaceRepository.updateCategory(
        categoryId,
        effectiveChanges,
        client,
      );
      if (!updated) throw categoryNotFound();
      return updated;
    });
  } catch (error) {
    rethrowCategoryConflict(error);
  }
}

module.exports = {
  createAdminCategory,
  getAdminCategory,
  listAdminCategories,
  updateAdminCategory,
};
