const express = require('express');
const credentialController =require('../controllers/credential.controller');
const { authenticate, optionalAuthenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { uploadTo } = require('../middleware/upload');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  createCredentialBodySchema,
  credentialItemParamsSchema,
  credentialListQuerySchema,
  credentialProviderParamsSchema,
  updateCredentialBodySchema,
} = require('../validators/credential.validators');
const credentialRouter = express.Router();

credentialRouter.get(
  '/:providerId/credentials',

  optionalAuthenticate,

  validateRequest({
    params: credentialProviderParamsSchema,
    query: credentialListQuerySchema,
  }),

  asyncHandler(
    credentialController.listCredentials,
  ),
);

credentialRouter.post(
  '/:providerId/credentials',

  authenticate,

  requireRole(
    'provider',
    'admin',
  ),

  uploadTo(
    'credential',
  ),

  validateRequest({
    params: credentialProviderParamsSchema,
    body: createCredentialBodySchema,
  }),

  asyncHandler(
    credentialController.createCredential,
  ),
);

credentialRouter.get(
  '/:providerId/credentials/:credentialId/file',

  authenticate,

  requireRole(
    'provider',
    'admin',
  ),

  validateRequest({
    params: credentialItemParamsSchema,
  }),

  asyncHandler(
    credentialController.downloadCredentialFile,
  ),
);

credentialRouter.patch(
  '/:providerId/credentials/:credentialId',

  authenticate,

  requireRole(
    'provider',
    'admin',
  ),

  validateRequest({
    params: credentialItemParamsSchema,
    body: updateCredentialBodySchema,
  }),

  asyncHandler(
    credentialController.updateCredential,
  ),
);

credentialRouter.delete(
  '/:providerId/credentials/:credentialId',

  authenticate,

  requireRole(
    'provider',
    'admin',
  ),

  validateRequest({
    params: credentialItemParamsSchema,
  }),

  asyncHandler(
    credentialController.deleteCredential,
  ),
);

module.exports = {
  credentialRouter,
};