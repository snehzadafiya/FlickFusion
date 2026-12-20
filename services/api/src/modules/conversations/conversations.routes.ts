import { Router, type Router as ExpressRouter } from 'express';
import {
  createDirectConversationSchema,
  createGroupConversationSchema,
} from '@flickfusion/validation';
import { authenticate } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import {
  createDirectConversationHandler,
  createGroupConversationHandler,
  getConversationHandler,
  listConversationsHandler,
} from './conversations.controller.js';

export const conversationsRouter: ExpressRouter = Router();

conversationsRouter.get('/', authenticate, listConversationsHandler);
conversationsRouter.post(
  '/direct',
  authenticate,
  validateBody(createDirectConversationSchema),
  createDirectConversationHandler,
);
conversationsRouter.post(
  '/group',
  authenticate,
  validateBody(createGroupConversationSchema),
  createGroupConversationHandler,
);
conversationsRouter.get('/:id', authenticate, getConversationHandler);
