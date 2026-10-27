const { withTransaction } = require('../config/database');
const credentialRepository = require('../repositories/credential.repository');
const marketplaceRepository = require('../repositories/marketplace.repository');
const providerRepository = require('../repositories/provider.repository');
const userRepository = require('../repositories/user.repository');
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

async function findProviderOrThrow(providerId, client) {
  const provider = await providerRepository.findProviderById(
    providerId,
    client,
  );

  if (!provider) {
    throw new AppError(
      404,
      'PROVIDER_NOT_FOUND',
      'Provider profile was not found.',
    );
  }

  return provider;
}

function canManageCredential(provider, user) {
  if (!user || user.accountStatus !== 'active') {
    return false;
  }

  const isOwner =
    provider.userId === user.id
    && user.roles.includes('provider');

  const isAdmin = user.roles.includes('admin');

  return isOwner || isAdmin;
}

async function assertProviderOwnership(
  providerId,
  userId,
  _roles,
  client,
) {
  const user = await userRepository.findUserById(
    userId,
    client,
  );

  const provider = await findProviderOrThrow(
    providerId,
    client,
  );

  if (!canManageCredential(provider, user)) {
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
  client,
) {
  const credential =
    await credentialRepository.findCredentialById(
      credentialId,
      client,
    );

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

async function validateCategory(categoryId, client) {
  if (categoryId === undefined || categoryId === null) {
    return;
  }

  const category =
    await marketplaceRepository.findCategoryById(
      categoryId,
      client,
    );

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

function credentialLockedError() {
  return new AppError(
    409,
    'CREDENTIAL_LOCKED',
    'A submitted or reviewed credential cannot be changed or deleted.',
  );
}

async function assertCredentialEditable(
  credentialId,
  client,
) {
  const locked =
    await credentialRepository.isCredentialLocked(
      credentialId,
      client,
    );

  if (locked === null) {
    throw new AppError(
      404,
      'CREDENTIAL_NOT_FOUND',
      'Credential was not found.',
    );
  }

  if (locked) {
    throw credentialLockedError();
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
  const provider = await findProviderOrThrow(
    providerId,
  );

  const user = auth?.userId
    ? await userRepository.findUserById(auth.userId)
    : null;

  const canManage = canManageCredential(
    provider,
    user,
  );

  if (!canManage) {
    const publicProvider =
      await providerRepository.findPublicProviderById(providerId);

    if (!publicProvider) {
      return {
        credentials: [],
        pagination: paginationMeta(query, 0),
      };
    }
  }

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
  return withTransaction(async (client) => {
    await credentialRepository.lockProviderForCredentialMutation(
      client,
      providerId,
    );

    await assertProviderOwnership(
      providerId,
      userId,
      roles,
      client,
    );

    const currentCredential =
      await findProviderCredentialOrThrow(
        providerId,
        credentialId,
        client,
      );

    await assertCredentialEditable(
      credentialId,
      client,
    );

    if (
      Object.hasOwn(changes, 'categoryId')
      && changes.categoryId !== null
    ) {
      await validateCategory(
        changes.categoryId,
        client,
      );
    }

    const effectiveCredential = {
      ...currentCredential,
      ...changes,
    };

    validateCredentialDateRange(
      effectiveCredential,
    );

    const updatedCredential =
      await credentialRepository.updateCredential(
        credentialId,
        changes,
        client,
        providerId,
      );

    if (!updatedCredential) {
      throw credentialLockedError();
    }

    return toOwnerCredentialResponse(
      updatedCredential,
    );
  });
}

async function removeCredential(
  providerId,
  credentialId,
  userId,
  roles,
) {
  let deletedCredential;

  try {
    deletedCredential = await withTransaction(
      async (client) => {
        await credentialRepository.lockProviderForCredentialMutation(
          client,
          providerId,
        );

        await assertProviderOwnership(
          providerId,
          userId,
          roles,
          client,
        );

        await findProviderCredentialOrThrow(
          providerId,
          credentialId,
          client,
        );

        await assertCredentialEditable(
          credentialId,
          client,
        );

        const deleted =
          await credentialRepository.deleteCredential(
            credentialId,
            client,
          );

        if (!deleted) {
          throw credentialLockedError();
        }

        return deleted;
      },
    );
  } catch (error) {
    const submissionForeignKeys = new Set([
      'provider_verification_submission_credentials_credential_fk',
      'provider_verification_submission_credentials_replacement_fk',
    ]);

    if (
      error.code === '23503'
      && submissionForeignKeys.has(error.constraint)
    ) {
      throw credentialLockedError();
    }

    throw error;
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

  if (
    !credential.documentStorageKey
    || !credential.documentStorageKey.startsWith(
      'private/credential/',
    )
  ) {
    throw new AppError(
      404,
      'FILE_NOT_FOUND',
      'The requested file was not found.',
    );
  }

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