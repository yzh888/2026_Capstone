const pushDeviceService = require('../services/push-device.service');

async function registerDevice(request, response) {
  const result = await pushDeviceService.registerDevice(
    request.auth.userId,
    request.validated.params.installationId,
    request.validated.body,
  );
  response.status(result.created ? 201 : 200).json({ device: result.device, pushEnabled: result.pushEnabled });
}

async function unregisterDevice(request, response) {
  await pushDeviceService.unregisterDevice(request.auth.userId, request.validated.params.installationId);
  response.status(204).end();
}

async function listDevices(request, response) {
  response.status(200).json(await pushDeviceService.listDevices(request.auth.userId));
}

module.exports = { listDevices, registerDevice, unregisterDevice };
