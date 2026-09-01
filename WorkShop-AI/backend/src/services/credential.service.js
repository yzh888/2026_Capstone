const credentialRepository = require('../repositories/credential.repository');
const marketplaceRepository = require('../repositories/marketplace.repository');
const providerRepository = require('../repositories/provider.repository');
const { AppError } = require('../utils/app-error');
const { paginationMeta } = require('../validators/common.validators');
const { discardStoredFile } = require('./file.service');

function toOwnerCredentialResponse(credential) {
  if (!credential) {
    return null;
  }

  const {
    documentStorageKey: _documentStorageKey,
    ...safeCredential
  } = credential;

  return safeCredential;
}

function toPublicCredentialResponse(credential) {
  if (!credential) {
    return null;
  }

  return {
    id: credential.id,
    providerId: credential.providerId,
    categoryId: credential.categoryId,

    credentialTypeCode: credential.credentialTypeCode,
    credentialName: credential.credentialName,
    issuer: credential.issuer,

    issueDate: credential.issueDate,
    expiryDate: credential.expiryDate,

    verificationStatus: credential.verificationStatus,
    verifiedAt: credential.verifiedAt,

    isPublic: credential.isPublic,

    createdAt: credential.createdAt,
    updatedAt: credential.updatedAt,
  };
}

async function findProviderOrThrow(providerId) {
  const provider = await providerRepository.findProviderById(providerId);

  if (!provider) {
    throw new AppError(
      404,
      'PROVIDER_NOT_FOUND',
      'Provider profile was not found.',
    );
  }

  return provider;
}

async function assertProviderOwnership(
  providerId,
  userId,
  roles,
) {
  const provider = await findProviderOrThrow(providerId);

  const isOwner = provider.userId === userId;
  const isAdmin =
    Array.isArray(roles)
    && roles.includes('admin');

  if (!isOwner && !isAdmin) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You cannot manage another provider credential.',
    );
  }

  return provider;
}

async function findProviderCredentialOrThrow(
  providerId,
  credentialId,
) {
  const credential =
    await credentialRepository.findCredentialById(credentialId);

  if (
    !credential
    || credential.providerId !== providerId
  ) {
    throw new AppError(
      404,
      'CREDENTIAL_NOT_FOUND',
      'Credential was not found.',
    );
  }

  return credential;
}


async function validateCategory(categoryId) {
  if (categoryId === undefined || categoryId === null) {
    return;
  }

  const category =
    await marketplaceRepository.findCategoryById(categoryId);

  if (!category) {
    throw new AppError(
      400,
      'INVALID_CATEGORY',
      'Credential category was not found.',
    );
  }
}

function validateCredentialDateRange(credential) {
  if (
    credential.issueDate
    && credential.expiryDate
    && credential.expiryDate < credential.issueDate
  ) {
    throw new AppError(
      400,
      'INVALID_CREDENTIAL_DATES',
      'Expiry date must not be earlier than issue date.',
    );
  }
}

async function addCredential(
  providerId,
  userId,
  roles,
  file,
  body,
) {
  if (!file) {
    throw new AppError(
      400,
      'FILE_REQUIRED',
      'A credential document must be uploaded in the "file" field.',
    );
  }

  try {
    await assertProviderOwnership(
      providerId,
      userId,
      roles,
    );

    await validateCategory(body.categoryId);
    validateCredentialDateRange(body);

    const credential =
      await credentialRepository.createCredential(
        providerId,
        {
          categoryId: body.categoryId,

          credentialTypeCode:
            body.credentialTypeCode,

          credentialName:
            body.credentialName,

          issuer:
            body.issuer,

          credentialNumber:
            body.credentialNumber,

          documentStorageKey:
            file.storageKey,

          issueDate:
            body.issueDate,

          expiryDate:
            body.expiryDate,

          isPublic:
            body.isPublic,

          originalFilename:
            file.originalname,

          mimeType:
            file.mimetype,

          sizeBytes:
            file.size,
        },
      );

    return toOwnerCredentialResponse(credential);
  } catch (error) {
    await discardStoredFile(file.storageKey);
    throw error;
  }
}

async function listCredentials(
  providerId,
  auth,
  query,
) {
  const provider = await findProviderOrThrow(providerId);

  const isOwner =
    auth?.userId === provider.userId;

  const isAdmin =
    Array.isArray(auth?.roles)
    && auth.roles.includes('admin');

  const canManage = isOwner || isAdmin;

  const result =
    await credentialRepository.listCredentialsByProvider(
      providerId,
      {
        page: query.page,
        limit: query.limit,
        publicOnly: !canManage,
      },
    );

  return {
    credentials: canManage
      ? result.items.map(toOwnerCredentialResponse)
      : result.items.map(toPublicCredentialResponse),

    pagination: paginationMeta(
      query,
      result.total,
    ),
  };
}

async function updateCredential(
  providerId,
  credentialId,
  userId,
  roles,
  changes,
) {
  await assertProviderOwnership(
    providerId,
    userId,
    roles,
  );

  const currentCredential =
    await findProviderCredentialOrThrow(
      providerId,
      credentialId,
    );

  if (
    Object.hasOwn(changes, 'categoryId')
    && changes.categoryId !== null
  ) {
    await validateCategory(changes.categoryId);
  }

  const effectiveCredential = {
    ...currentCredential,
    ...changes,
  };

  validateCredentialDateRange(effectiveCredential);

  const updatedCredential =
    await credentialRepository.updateCredential(
      credentialId,
      changes,
    );

  if (!updatedCredential) {
    throw new AppError(
      404,
      'CREDENTIAL_NOT_FOUND',
      'Credential was not found.',
    );
  }

  return toOwnerCredentialResponse(updatedCredential);
}

async function removeCredential(
  providerId,
  credentialId,
  userId,
  roles,
) {
  await assertProviderOwnership(
    providerId,
    userId,
    roles,
  );

  await findProviderCredentialOrThrow(
    providerId,
    credentialId,
  );

  const deletedCredential =
    await credentialRepository.deleteCredential(
      credentialId,
    );

  if (!deletedCredential) {
    throw new AppError(
      404,
      'CREDENTIAL_NOT_FOUND',
      'Credential was not found.',
    );
  }

  await discardStoredFile(
    deletedCredential.documentStorageKey,
  );
}

async function getCredentialFile(
  providerId,
  credentialId,
  userId,
  roles,
) {
  await assertProviderOwnership(
    providerId,
    userId,
    roles,
  );

  const credential =
    await findProviderCredentialOrThrow(
      providerId,
      credentialId,
    );

  return {
    storageKey:
      credential.documentStorageKey,

    downloadName:
      credential.originalFilename
      || `credential-${credential.id}`,
  };
}

module.exports = {
  addCredential,
  getCredentialFile,
  listCredentials,
  removeCredential,
  toOwnerCredentialResponse,
  toPublicCredentialResponse,
  updateCredential,
};