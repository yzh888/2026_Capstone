const fs = require('node:fs/promises');
const { withTransaction } = require('../config/database');
const { absolutePathFor, BUCKETS } = require('../config/storage');
const credentialRepository = require('../repositories/credential.repository');
const providerRepository = require('../repositories/provider.repository');
const verificationRepository = require(
  '../repositories/provider-verification.repository',
);
const userRepository = require('../repositories/user.repository');
const { AppError } = require('../utils/app-error');
const { paginationMeta } = require('../validators/common.validators');
const {
  adminSubmissionListQuerySchema,
  createSubmissionBodySchema,
  decideSubmissionBodySchema,
  providerSubmissionListQuerySchema,
} = require('../validators/provider-verification.validators');

function parseInput(schema, input) {
  const result = schema.safeParse(input);

  if (!result.success) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Request validation failed.',
      result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }

  return result.data;
}

function hasValue(value) {
  return typeof value === 'string'
    ? value.trim().length > 0
    : value !== null && value !== undefined;
}

function assertBusinessDetailsComplete(details) {
  if (!details) {
    throw new AppError(
      409,
      'BUSINESS_DETAILS_INCOMPLETE',
      'Provider business details must be completed before submission.',
    );
  }

  const requiredByStatus = {
    non_merchant: [
      'legalName',
      'registeredLocationId',
    ],
    esnaf: [
      'legalName',
      'tradeName',
      'taxNumber',
      'kepAddress',
      'registeredLocationId',
    ],
    tacir: [
      'legalName',
      'tradeName',
      'mersisNumber',
      'kepAddress',
      'registeredLocationId',
    ],
  };

  const required = requiredByStatus[details.commercialStatus];

  if (!required) {
    throw new AppError(
      409,
      'BUSINESS_DETAILS_INCOMPLETE',
      'Provider commercial status is not supported for verification.',
    );
  }

  const missing = required.filter(
    (field) => !hasValue(details[field]),
  );

  if (missing.length > 0) {
    throw new AppError(
      409,
      'BUSINESS_DETAILS_INCOMPLETE',
      'Provider business details are incomplete.',
      missing.map((field) => ({
        field,
        message: 'This field is required for verification.',
      })),
    );
  }
}

function hasBusinessProfileChanges(
  provider,
  details,
  snapshot,
) {
  const profileFields = [
    'businessName',
    'profileDescription',
    'experienceYears',
  ];

  if (
    profileFields.some(
      (field) => provider[field] !== snapshot[field],
    )
  ) {
    return true;
  }

  const detailFields = [
    'entityType',
    'commercialStatus',
    'legalName',
    'tradeName',
    'registeredBrandName',
    'taxOffice',
    'taxNumber',
    'mersisNumber',
    'kepAddress',
    'registeredLocationId',
  ];

  return detailFields.some(
    (field) =>
      details[field] !== snapshot.businessDetails[field],
  );
}

async function requireActiveProviderUser(userId, client) {
  const user = await userRepository.findUserById(userId, client);

  if (
    !user
    || user.accountStatus !== 'active'
    || !user.roles.includes('provider')
  ) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'An active provider account is required.',
    );
  }
}

async function requireCurrentAdmin(userId, client) {
  const allowed =
    await verificationRepository.isCurrentActiveAdmin(userId, client);

  if (!allowed) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'An active administrator account is required.',
    );
  }
}

async function findOwnedProvider(userId, client) {
  await requireActiveProviderUser(userId, client);

  const provider = await providerRepository.findProviderByUserId(
    userId,
    client,
  );

  if (!provider) {
    throw new AppError(
      404,
      'PROVIDER_PROFILE_NOT_FOUND',
      'The authenticated user does not have a provider profile.',
    );
  }

  return provider;
}

async function databaseToday(client) {
  const result = await client.query(
    'SELECT CURRENT_DATE::TEXT AS today',
  );

  return result.rows[0].today;
}

async function assertCredentialFileReady(
  credential,
  today,
) {
  if (credential.verificationStatus !== 'pending') {
    throw new AppError(
      409,
      'CREDENTIAL_NOT_PENDING',
      'A submitted credential must be pending verification.',
    );
  }

  if (
    credential.expiryDate
    && credential.expiryDate < today
  ) {
    throw new AppError(
      409,
      'CREDENTIAL_EXPIRED',
      'An expired credential cannot be submitted or approved.',
    );
  }

  const storageKey = credential.documentStorageKey;
  const prefix = 'private/credential/';

  if (
    typeof storageKey !== 'string'
    || !storageKey.startsWith(prefix)
  ) {
    throw new AppError(
      409,
      'CREDENTIAL_FILE_UNAVAILABLE',
      'Credential document storage is invalid.',
    );
  }

  const filename = storageKey.slice(prefix.length);

  if (
    !filename
    || filename === '.'
    || filename === '..'
    || filename.includes('/')
    || filename.includes('\\')
  ) {
    throw new AppError(
      409,
      'CREDENTIAL_FILE_UNAVAILABLE',
      'Credential document storage is invalid.',
    );
  }

  if (
    !BUCKETS.credential.mime.includes(credential.mimeType)
  ) {
    throw new AppError(
      409,
      'CREDENTIAL_FILE_UNAVAILABLE',
      'Credential document type is invalid.',
    );
  }

  let file;

  try {
    file = await fs.stat(absolutePathFor(storageKey));
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new AppError(
        409,
        'CREDENTIAL_FILE_UNAVAILABLE',
        'Credential document was not found.',
      );
    }

    throw error;
  }

  if (
    !file.isFile()
    || file.size === 0
    || (
      credential.sizeBytes !== null
      && credential.sizeBytes !== file.size
    )
  ) {
    throw new AppError(
      409,
      'CREDENTIAL_FILE_UNAVAILABLE',
      'Credential document is empty or differs from its stored metadata.',
    );
  }
}

async function getLatestSubmission(providerId, client) {
  const result = await verificationRepository.listSubmissions(
    {
      providerId,
      page: 1,
      limit: 1,
    },
    client,
  );

  return result.items[0] ?? null;
}

async function getLatestApprovedSubmission(providerId, client) {
  const result = await verificationRepository.listSubmissions(
    {
      providerId,
      status: 'verified',
      page: 1,
      limit: 1,
    },
    client,
  );

  return result.items[0] ?? null;
}

async function assertBusinessOnlySubmissionAllowed(
  client,
  lockedProvider,
  currentProvider,
  businessDetails,
) {
  if (
    lockedProvider.verificationStatus !== 'verified'
    && lockedProvider.verificationStatus !== 'rejected'
  ) {
    throw new AppError(
      409,
      'CREDENTIAL_REQUIRED',
      'An initial verification requires a credential.',
    );
  }

  const latest = await getLatestSubmission(
    lockedProvider.id,
    client,
  );
  const approved = await getLatestApprovedSubmission(
    lockedProvider.id,
    client,
  );

  if (!latest || !approved) {
    throw new AppError(
      409,
      'CREDENTIAL_REQUIRED',
      'A prior approved verification is required to reuse credentials.',
    );
  }

  const approvedSnapshot =
    await verificationRepository.findSubmissionSnapshot(
      approved.id,
      client,
    );

  if (!approvedSnapshot) {
    throw new AppError(
      409,
      'VERIFICATION_SNAPSHOT_REQUIRED',
      'The prior approved application has no business snapshot.',
    );
  }

  if (
    latest.status === 'rejected'
    && lockedProvider.verificationStatus === 'rejected'
  ) {
    const rejectedCredentials =
      await verificationRepository.listSubmissionCredentials(
        latest.id,
        client,
      );

    if (rejectedCredentials.length > 0) {
      throw new AppError(
        409,
        'CREDENTIAL_REQUIRED',
        'A rejected credential application requires new credentials.',
      );
    }
  } else if (
    latest.status !== 'verified'
    || lockedProvider.verificationStatus !== 'verified'
  ) {
    throw new AppError(
      409,
      'VERIFICATION_STATE_CHANGED',
      'The provider verification state does not permit a business-only submission.',
    );
  }

  const latestSnapshot =
    await verificationRepository.findSubmissionSnapshot(
      latest.id,
      client,
    );

  if (!latestSnapshot) {
    throw new AppError(
      409,
      'VERIFICATION_SNAPSHOT_REQUIRED',
      'The latest application has no business snapshot.',
    );
  }

  if (
    !hasBusinessProfileChanges(
      currentProvider,
      businessDetails,
      latestSnapshot,
    )
  ) {
    throw new AppError(
      409,
      'BUSINESS_DETAILS_UNCHANGED',
      'Change business details before submitting a business-only application.',
    );
  }
}

async function getSubmissionDetail(submissionId, client) {
  const submission =
    await verificationRepository.findSubmissionById(
      submissionId,
      client,
    );

  if (!submission) return null;

  const snapshot =
    await verificationRepository.findSubmissionSnapshot(
      submissionId,
      client,
    );

  // Applications created before migration 021 have no reconstructable
  // submission-time snapshot. Keep their previous read behavior explicit.
  const businessDetails = snapshot
    ? snapshot.businessDetails
    : await verificationRepository.findBusinessDetailsByProviderId(
        submission.providerId,
        client,
      );

  const credentials =
    await verificationRepository.listSubmissionCredentials(
      submissionId,
      client,
    );

  const provider = snapshot
    ? {
        ...submission.provider,
        businessName: snapshot.businessName,
        profileDescription: snapshot.profileDescription,
        experienceYears: snapshot.experienceYears,
      }
    : submission.provider;

  return {
    ...submission,
    provider,
    businessDetails,
    businessDetailsSource: snapshot
      ? 'submission_snapshot'
      : 'current_legacy',
    snapshotCapturedAt: snapshot?.capturedAt ?? null,
    credentials,
  };
}

async function submitProviderVerification(userId, input) {
  const body = parseInput(createSubmissionBodySchema, input);

  try {
    return await withTransaction(async (client) => {
      const provider = await findOwnedProvider(userId, client);

      const lockedProvider =
        await verificationRepository.lockProviderForVerification(
          client,
          provider.id,
        );

      if (
        !lockedProvider
        || lockedProvider.userId !== userId
        || lockedProvider.ownerAccountStatus !== 'active'
      ) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'An active owned provider profile is required.',
        );
      }

      if (lockedProvider.verificationStatus === 'suspended') {
        throw new AppError(
          409,
          'PROVIDER_SUSPENDED',
          'A suspended provider cannot submit verification.',
        );
      }

      const pendingId =
        await verificationRepository.findPendingSubmissionByProviderId(
          provider.id,
          client,
        );

      if (pendingId) {
        throw new AppError(
          409,
          'VERIFICATION_ALREADY_PENDING',
          'This provider already has a pending verification submission.',
        );
      }

      const currentProvider =
        await providerRepository.findProviderById(
          provider.id,
          client,
        );

      const businessDetails =
        await verificationRepository.findBusinessDetailsByProviderId(
          provider.id,
          client,
        );

      assertBusinessDetailsComplete(businessDetails);

      if (body.credentials.length === 0) {
        await assertBusinessOnlySubmissionAllowed(
          client,
          lockedProvider,
          currentProvider,
          businessDetails,
        );
      }

      const newIds = body.credentials.map(
        (item) => item.credentialId,
      );

      const replacementIds = body.credentials
        .map((item) => item.replacesCredentialId)
        .filter(Boolean);

      const allIds = [
        ...new Set([...newIds, ...replacementIds]),
      ];

      const lockedCredentials =
        await verificationRepository.lockCredentialsForSubmission(
          client,
          provider.id,
          allIds,
        );

      const byId = new Map(
        lockedCredentials.map(
          (item) => [item.id.toLowerCase(), item],
        ),
      );

      if (byId.size !== allIds.length) {
        throw new AppError(
          409,
          'CREDENTIAL_NOT_AVAILABLE',
          'Every submitted and replaced credential must belong to this provider.',
        );
      }

      const previouslySubmitted =
        await verificationRepository.findPreviouslySubmittedCredentialIds(
          client,
          provider.id,
          newIds,
        );

      if (previouslySubmitted.length > 0) {
        throw new AppError(
          409,
          'CREDENTIAL_ALREADY_SUBMITTED',
          'Upload a new credential for each new verification submission.',
        );
      }

      const today = body.credentials.length > 0
        ? await databaseToday(client)
        : null;

      for (const item of body.credentials) {
        const newCredential = byId.get(
          item.credentialId.toLowerCase(),
        );

        if (newCredential.verificationStatus !== 'pending') {
          throw new AppError(
            409,
            'CREDENTIAL_NOT_PENDING',
            'Newly submitted credentials must be pending verification.',
          );
        }

        if (item.replacesCredentialId) {
          const oldCredential = byId.get(
            item.replacesCredentialId.toLowerCase(),
          );

          if (
            oldCredential.verificationStatus !== 'verified'
            || oldCredential.alreadyReplaced
          ) {
            throw new AppError(
              409,
              'INVALID_CREDENTIAL_REPLACEMENT',
              'The replaced credential must be currently verified and not already replaced.',
            );
          }
        }

        const credential =
          await credentialRepository.findCredentialById(
            item.credentialId,
            client,
          );

        if (
          !credential
          || credential.providerId !== provider.id
        ) {
          throw new AppError(
            409,
            'CREDENTIAL_NOT_AVAILABLE',
            'A submitted credential is unavailable.',
          );
        }

        await assertCredentialFileReady(
          credential,
          today,
        );
      }

      const submissionId =
        await verificationRepository.createSubmission(
          client,
          provider.id,
        );

      const snapshotCreated =
        await verificationRepository.createSubmissionSnapshot(
          client,
          submissionId,
          provider.id,
        );

      if (!snapshotCreated) {
        throw new AppError(
          409,
          'BUSINESS_DETAILS_INCOMPLETE',
          'Provider business details changed before the snapshot was captured.',
        );
      }

      await verificationRepository.addSubmissionCredentials(
        client,
        submissionId,
        provider.id,
        body.credentials,
      );

      if (lockedProvider.verificationStatus !== 'verified') {
        const updated =
          await verificationRepository.setProviderVerificationStatus(
            client,
            provider.id,
            'pending',
          );

        if (!updated) {
          throw new AppError(
            409,
            'PROVIDER_STATE_CHANGED',
            'Provider verification state changed during submission.',
          );
        }
      }

      return getSubmissionDetail(submissionId, client);
    });
  } catch (error) {
    if (
      error.code === '23505'
      && error.constraint
        === 'provider_verification_one_pending_per_provider_idx'
    ) {
      throw new AppError(
        409,
        'VERIFICATION_ALREADY_PENDING',
        'This provider already has a pending verification submission.',
      );
    }

    throw error;
  }
}

async function listProviderSubmissions(userId, query) {
  const filters = parseInput(
    providerSubmissionListQuerySchema,
    query,
  );

  const provider = await findOwnedProvider(userId);

  const result = await verificationRepository.listSubmissions({
    ...filters,
    providerId: provider.id,
  });

  return {
    submissions: result.items,
    pagination: paginationMeta(filters, result.total),
  };
}

async function getProviderSubmission(userId, submissionId) {
  const provider = await findOwnedProvider(userId);
  const submission = await getSubmissionDetail(submissionId);

  if (
    !submission
    || submission.providerId !== provider.id
  ) {
    throw new AppError(
      404,
      'VERIFICATION_SUBMISSION_NOT_FOUND',
      'Verification submission was not found.',
    );
  }

  return submission;
}

async function listAdminSubmissions(adminUserId, query) {
  await requireCurrentAdmin(adminUserId);

  const filters = parseInput(
    adminSubmissionListQuerySchema,
    query,
  );

  const result =
    await verificationRepository.listSubmissions(filters);

  return {
    submissions: result.items,
    pagination: paginationMeta(filters, result.total),
  };
}

async function getAdminSubmission(
  adminUserId,
  submissionId,
) {
  await requireCurrentAdmin(adminUserId);

  const submission = await getSubmissionDetail(submissionId);

  if (!submission) {
    throw new AppError(
      404,
      'VERIFICATION_SUBMISSION_NOT_FOUND',
      'Verification submission was not found.',
    );
  }

  return submission;
}

async function decideProviderVerification(
  adminUserId,
  submissionId,
  input,
) {
  const body = parseInput(
    decideSubmissionBodySchema,
    input,
  );

  await requireCurrentAdmin(adminUserId);

  const current =
    await verificationRepository.findSubmissionById(
      submissionId,
    );

  if (!current) {
    throw new AppError(
      404,
      'VERIFICATION_SUBMISSION_NOT_FOUND',
      'Verification submission was not found.',
    );
  }

  return withTransaction(async (client) => {
    const provider =
      await verificationRepository.lockProviderForVerification(
        client,
        current.providerId,
      );

    if (!provider) {
      throw new AppError(
        404,
        'PROVIDER_NOT_FOUND',
        'Provider profile was not found.',
      );
    }

    const submission =
      await verificationRepository.lockSubmissionById(
        client,
        submissionId,
      );

    if (
      !submission
      || submission.providerId !== provider.id
    ) {
      throw new AppError(
        409,
        'VERIFICATION_STATE_CHANGED',
        'Verification submission changed during review.',
      );
    }

    if (submission.status !== 'pending') {
      throw new AppError(
        409,
        'VERIFICATION_ALREADY_REVIEWED',
        'This verification submission has already been reviewed.',
      );
    }

    await requireCurrentAdmin(adminUserId, client);

    if (
      body.decision === 'approve'
      && (
        provider.verificationStatus === 'suspended'
        || provider.ownerAccountStatus !== 'active'
      )
    ) {
      throw new AppError(
        409,
        'PROVIDER_SUSPENDED',
        'An unavailable provider cannot be approved.',
      );
    }

    const snapshot =
      await verificationRepository.findSubmissionSnapshot(
        submissionId,
        client,
      );

    const submitted =
      await verificationRepository.listSubmissionCredentials(
        submissionId,
        client,
      );

    if (submitted.length === 0) {
      const priorApproval =
        await getLatestApprovedSubmission(
          provider.id,
          client,
        );

      if (!snapshot || !priorApproval) {
        throw new AppError(
          409,
          'VERIFICATION_INCOMPLETE',
          'A business-only application requires a snapshot and prior approval.',
        );
      }
    }

    const newIds = submitted.map((item) => item.id);

    const replacementIds = submitted
      .map((item) => item.replacesCredential?.id)
      .filter(Boolean);

    const allIds = [
      ...new Set([...newIds, ...replacementIds]),
    ];

    const lockedCredentials =
      await verificationRepository.lockCredentialsForSubmission(
        client,
        provider.id,
        allIds,
      );

    const byId = new Map(
      lockedCredentials.map(
        (item) => [item.id.toLowerCase(), item],
      ),
    );

    if (byId.size !== allIds.length) {
      throw new AppError(
        409,
        'CREDENTIAL_NOT_AVAILABLE',
        'Submission credentials changed during review.',
      );
    }

    const today =
      body.decision === 'approve' && submitted.length > 0
        ? await databaseToday(client)
        : null;

    if (body.decision === 'approve') {
      const businessDetails = snapshot
        ? snapshot.businessDetails
        : await verificationRepository.findBusinessDetailsByProviderId(
            provider.id,
            client,
          );

      assertBusinessDetailsComplete(businessDetails);

      if (snapshot) {
        const currentProvider =
          await providerRepository.findProviderById(
            provider.id,
            client,
          );

        const currentBusinessDetails =
          await verificationRepository.findBusinessDetailsByProviderId(
            provider.id,
            client,
          );

        if (
          !currentBusinessDetails
          || hasBusinessProfileChanges(
            currentProvider,
            currentBusinessDetails,
            snapshot,
          )
        ) {
          throw new AppError(
            409,
            'VERIFICATION_STATE_CHANGED',
            'Business details changed while the application was pending.',
          );
        }
      }
    }

    for (const item of submitted) {
      const locked = byId.get(item.id.toLowerCase());

      if (locked.verificationStatus !== 'pending') {
        throw new AppError(
          409,
          'CREDENTIAL_STATE_CHANGED',
          'A submitted credential is no longer pending.',
        );
      }

      if (body.decision !== 'approve') {
        continue;
      }

      if (item.replacesCredential) {
        const replaced = byId.get(
          item.replacesCredential.id.toLowerCase(),
        );

        if (
          replaced.verificationStatus !== 'verified'
          || replaced.alreadyReplaced
        ) {
          throw new AppError(
            409,
            'INVALID_CREDENTIAL_REPLACEMENT',
            'The replaced credential is no longer eligible.',
          );
        }
      }

      const credential =
        await credentialRepository.findCredentialById(
          item.id,
          client,
        );

      if (
        !credential
        || credential.providerId !== provider.id
      ) {
        throw new AppError(
          409,
          'CREDENTIAL_NOT_AVAILABLE',
          'A submitted credential is unavailable.',
        );
      }

      await assertCredentialFileReady(
        credential,
        today,
      );
    }

    const approved = body.decision === 'approve';
    const nextSubmissionStatus = approved
      ? 'verified'
      : 'rejected';

    const rejectionReason = approved
      ? null
      : body.rejectionReason;

    const marked =
      await verificationRepository.markSubmissionDecision(
        client,
        submissionId,
        {
          status: nextSubmissionStatus,
          reviewerUserId: adminUserId,
          reviewNote: body.reviewNote,
          rejectionReason,
        },
      );

    if (!marked) {
      throw new AppError(
        409,
        'VERIFICATION_ALREADY_REVIEWED',
        'This verification submission has already been reviewed.',
      );
    }

    const changedCredentials =
      await verificationRepository.setSubmittedCredentialStatus(
        client,
        submissionId,
        nextSubmissionStatus,
        rejectionReason,
      );

    if (changedCredentials !== submitted.length) {
      throw new AppError(
        409,
        'CREDENTIAL_STATE_CHANGED',
        'Not all submitted credentials could be reviewed.',
      );
    }

    const nextProviderStatus = approved
      ? 'verified'
      : provider.verificationStatus === 'suspended'
        ? 'suspended'
        : 'rejected';

    if (
      nextProviderStatus !== provider.verificationStatus
    ) {
      const updated =
        await verificationRepository.setProviderVerificationStatus(
          client,
          provider.id,
          nextProviderStatus,
        );

      if (!updated) {
        throw new AppError(
          409,
          'PROVIDER_STATE_CHANGED',
          'Provider verification state changed during review.',
        );
      }
    }

    return getSubmissionDetail(submissionId, client);
  });
}

module.exports = {
  decideProviderVerification,
  getAdminSubmission,
  getProviderSubmission,
  listAdminSubmissions,
  listProviderSubmissions,
  submitProviderVerification,
};