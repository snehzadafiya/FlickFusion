import { Router, type Router as ExpressRouter } from 'express';
import { registerPushTokenSchema } from '@flickfusion/validation';
import { authenticate } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import {
  listDevicesHandler,
  registerPushTokenHandler,
  revokeDeviceSessionHandler,
} from './devices.controller.js';

export const devicesRouter: ExpressRouter = Router();

devicesRouter.get('/', authenticate, listDevicesHandler);
devicesRouter.post(
  '/push-token',
  authenticate,
  validateBody(registerPushTokenSchema),
  registerPushTokenHandler,
);
devicesRouter.delete('/:sessionId', authenticate, revokeDeviceSessionHandler);
