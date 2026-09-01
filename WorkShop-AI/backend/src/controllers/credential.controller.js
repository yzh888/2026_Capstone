const credentialService = require('../services/credential.service');
const { sendPrivateFile } = require('../services/file.service');

async function createCredential(request, response) {
  const credential = await credentialService.addCredential(
    request.validated.params.providerId,
    request.auth.userId,
    request.auth.roles,
    request.file,
    request.validated.body,
  );

  response.status(201).json({
    credential,
  });
}

async function listCredentials(request, response) {
  const result = await credentialService.listCredentials(
    request.validated.params.providerId,
    request.auth,
    request.validated.query,
  );

  response.status(200).json(result);
}

async function updateCredential(request, response) {
  const credential = await credentialService.updateCredential(
    request.validated.params.providerId,
    request.validated.params.credentialId,
    request.auth.userId,
    request.auth.roles,
    request.validated.body,
  );

  response.status(200).json({
    credential,
  });
}


async function deleteCredential(request, response) {
  await credentialService.removeCredential(
    request.validated.params.providerId,
    request.validated.params.credentialId,
    request.auth.userId,
    request.auth.roles,
  );

  response.status(204).send();
}

async function downloadCredentialFile(request, response) {
  const file = await credentialService.getCredentialFile(
    request.validated.params.providerId,
    request.validated.params.credentialId,
    request.auth.userId,
    request.auth.roles,
  );

  return sendPrivateFile(
    response,
    file.storageKey,
    {
      downloadName: file.downloadName,
    },
  );
}

module.exports = {
  createCredential,
  deleteCredential,
  downloadCredentialFile,
  listCredentials,
  updateCredential,
};