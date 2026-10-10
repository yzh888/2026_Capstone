const express = require('express');
const userController = require('../controllers/user.controller');
const { authenticate } = require('../middleware/authenticate');
const { uploadTo } = require('../middleware/upload');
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
// Account photo for every role. Reuses the public "avatar" bucket that the
// provider photo already uses (JPEG/PNG/WebP, 5 MB, field name "file").
// authenticate runs first (router-level), so multer never writes a file for
// an anonymous request.
userRouter.put(
  '/me/avatar',
  uploadTo('avatar'),
  asyncHandler(userController.replaceCurrentUserAvatar),
);
userRouter.delete('/me/avatar', asyncHandler(userController.removeCurrentUserAvatar));

module.exports = { userRouter };

