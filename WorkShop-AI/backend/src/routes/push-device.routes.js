const express = require('express');
const pushDeviceController = require('../controllers/push-device.controller');
const { authenticate } = require('../middleware/authenticate');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const { pushDeviceParamsSchema, registerPushDeviceBodySchema } = require('../validators/push-device.validators');

const pushDeviceRouter = express.Router();
pushDeviceRouter.use(authenticate);
pushDeviceRouter.get('/', asyncHandler(pushDeviceController.listDevices));
pushDeviceRouter.put(
  '/:installationId',
  validateRequest({ params: pushDeviceParamsSchema, body: registerPushDeviceBodySchema }),
  asyncHandler(pushDeviceController.registerDevice),
);
pushDeviceRouter.delete(
  '/:installationId',
  validateRequest({ params: pushDeviceParamsSchema }),
  asyncHandler(pushDeviceController.unregisterDevice),
);

module.exports = { pushDeviceRouter };
