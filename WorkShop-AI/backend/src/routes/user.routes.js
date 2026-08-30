const express = require('express');
const userController = require('../controllers/user.controller');
const { authenticate } = require('../middleware/authenticate');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const { updateCurrentUserBodySchema } = require('../validators/user.validators');

const userRouter = express.Router();

userRouter.use(authenticate);
userRouter.get('/me', asyncHandler(userController.getCurrentUser));
userRouter.patch(
  '/me',
  validateRequest({ body: updateCurrentUserBodySchema }),
  asyncHandler(userController.updateCurrentUser),
);

module.exports = { userRouter };

