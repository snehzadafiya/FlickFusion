import { Router, type Router as ExpressRouter } from 'express';
import { updateSettingsSchema } from '@flickfusion/validation';
import { authenticate } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { getSettingsHandler, updateSettingsHandler } from './settings.controller.js';

export const settingsRouter: ExpressRouter = Router();

settingsRouter.get('/', authenticate, getSettingsHandler);
settingsRouter.patch('/', authenticate, validateBody(updateSettingsSchema), updateSettingsHandler);
