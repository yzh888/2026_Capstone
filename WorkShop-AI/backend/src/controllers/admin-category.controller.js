const adminCategoryService = require('../services/admin-category.service');

async function listAdminCategories(request, response) {
  const result = await adminCategoryService.listAdminCategories(
    request.auth.userId,
    request.validated.query,
  );
  response.status(200).json(result);
}

async function getAdminCategory(request, response) {
  const category = await adminCategoryService.getAdminCategory(
    request.auth.userId,
    request.validated.params.categoryId,
  );
  response.status(200).json({ category });
}

async function createAdminCategory(request, response) {
  const category = await adminCategoryService.createAdminCategory(
    request.auth.userId,
    request.validated.body,
  );
  response.status(201).json({ category });
}

async function updateAdminCategory(request, response) {
  const category = await adminCategoryService.updateAdminCategory(
    request.auth.userId,
    request.validated.params.categoryId,
    request.validated.body,
  );
  response.status(200).json({ category });
}

module.exports = {
  createAdminCategory,
  getAdminCategory,
  listAdminCategories,
  updateAdminCategory,
};
