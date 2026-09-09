const express = require('express');
const authController = require('../controllers/auth.controller');
const { authenticate } = require('../middleware/authenticate');
const { validateRequest } = require('../middleware/validate-request');
const {
  loginBodySchema,
  refreshTokenBodySchema,
  registerBodySchema,
  googleMobileBodySchema
} = require('../validators/auth.validators');
const { asyncHandler } = require('../utils/async-handler');

const authRouter = express.Router();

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

module.exports = { authRouter };

