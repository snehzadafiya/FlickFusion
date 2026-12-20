import { Router, type Router as ExpressRouter } from 'express';
import {
  deleteAccountSchema,
  updateProfileSchema,
  updateStatusSchema,
} from '@flickfusion/validation';
import { authenticate, optionalAuthenticate } from '../../middleware/auth.js';
import { avatarUpload } from '../../middleware/upload.js';
import { validateBody } from '../../middleware/validate.js';
import {
  deleteAccountHandler,
  exportDataHandler,
  getMyProfileHandler,
  getPublicProfileHandler,
  serveAvatarHandler,
  updateMyProfileHandler,
  updateMyStatusHandler,
  uploadAvatarHandler,
} from './users.controller.js';

export const usersRouter: ExpressRouter = Router();

usersRouter.get('/avatars/:filename', serveAvatarHandler);
usersRouter.get('/me/profile', authenticate, getMyProfileHandler);
usersRouter.patch('/me/profile', authenticate, validateBody(updateProfileSchema), updateMyProfileHandler);
usersRouter.patch('/me/status', authenticate, validateBody(updateStatusSchema), updateMyStatusHandler);
usersRouter.post('/me/avatar', authenticate, avatarUpload.single('avatar'), uploadAvatarHandler);
usersRouter.get('/me/export', authenticate, exportDataHandler);
usersRouter.delete('/me', authenticate, validateBody(deleteAccountSchema), deleteAccountHandler);
usersRouter.get('/:username', optionalAuthenticate, getPublicProfileHandler);
