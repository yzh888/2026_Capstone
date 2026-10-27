const express = require('express');
const { rateLimit } = require('express-rate-limit');
const authController = require('../controllers/auth.controller');
const { serverConfig } = require('../config/env');
const { authenticate } = require('../middleware/authenticate');
const { validateRequest } = require('../middleware/validate-request');
const { AppError } = require('../utils/app-error');
const {
  googleMobileBodySchema,
  loginBodySchema,
  mfaAdminSetupBodySchema,
  mfaEnableBodySchema,
  mfaManagementBodySchema,
  mfaRecoveryBodySchema,
  mfaSetupBodySchema,
  mfaVerifyBodySchema,
  refreshTokenBodySchema,
  registerBodySchema,
} = require('../validators/auth.validators');
const { asyncHandler } = require('../utils/async-handler');

const authRouter = express.Router();
const mfaChallengeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => serverConfig.nodeEnv === 'test',
  handler: (_request, _response, next) => next(new AppError(
    429, 'MFA_RATE_LIMITED', 'Too many 2FA attempts. Try again later.',
  )),
});
const mfaManagementLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => serverConfig.nodeEnv === 'test',
  keyGenerator: (request) => request.auth.userId,
  handler: (_request, _response, next) => next(new AppError(
    429, 'MFA_RATE_LIMITED', 'Too many 2FA attempts. Try again later.',
  )),
});

authRouter.post(
  '/register',
  validateRequest({ body: registerBodySchema }),
  asyncHandler(authController.register),
);
authRouter.post(
  '/login',
  validateRequest({ body: loginBodySchema }),
  asyncHandler(authController.login),
);
authRouter.post(
  '/refresh',
  validateRequest({ body: refreshTokenBodySchema }),
  asyncHandler(authController.refresh),
);
authRouter.post(
  '/logout',
  validateRequest({ body: refreshTokenBodySchema }),
  asyncHandler(authController.logout),
);
authRouter.get('/google', authController.googleRedirect);
authRouter.get('/google/callback', asyncHandler(authController.googleCallback));
authRouter.post(
  '/google/mobile',
  validateRequest({ body: googleMobileBodySchema }),
  asyncHandler(authController.googleMobile),
);
authRouter.get('/me', authenticate, asyncHandler(authController.me));

// A login challenge is not an access token. These endpoints authenticate it
// inside the MFA service and must remain available before a full session exists.
authRouter.post(
  '/2fa/verify',
  mfaChallengeLimiter,
  validateRequest({ body: mfaVerifyBodySchema }),
  asyncHandler(authController.mfaVerify),
);
authRouter.post(
  '/2fa/recovery',
  mfaChallengeLimiter,
  validateRequest({ body: mfaRecoveryBodySchema }),
  asyncHandler(authController.mfaRecovery),
);
authRouter.post(
  '/2fa/admin/setup',
  mfaChallengeLimiter,
  validateRequest({ body: mfaAdminSetupBodySchema }),
  asyncHandler(authController.mfaAdminSetup),
);
authRouter.post(
  '/2fa/admin/enable',
  mfaChallengeLimiter,
  validateRequest({ body: mfaVerifyBodySchema }),
  asyncHandler(authController.mfaAdminEnable),
);

authRouter.get('/2fa/status', authenticate, asyncHandler(authController.mfaStatus));
authRouter.post(
  '/2fa/setup',
  authenticate,
  mfaManagementLimiter,
  validateRequest({ body: mfaSetupBodySchema }),
  asyncHandler(authController.mfaSetup),
);
authRouter.post(
  '/2fa/enable',
  authenticate,
  mfaManagementLimiter,
  validateRequest({ body: mfaEnableBodySchema }),
  asyncHandler(authController.mfaEnable),
);
authRouter.post(
  '/2fa/disable',
  authenticate,
  mfaManagementLimiter,
  validateRequest({ body: mfaManagementBodySchema }),
  asyncHandler(authController.mfaDisable),
);
authRouter.post(
  '/2fa/recovery-codes/rotate',
  authenticate,
  mfaManagementLimiter,
  validateRequest({ body: mfaManagementBodySchema }),
  asyncHandler(authController.mfaRotateRecoveryCodes),
);

module.exports = { authRouter };

