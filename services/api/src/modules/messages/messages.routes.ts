import { Router, type Router as ExpressRouter } from 'express';
import {
  editMessageSchema,
  messageListQuerySchema,
  messageReactionSchema,
  sendMessageSchema,
} from '@flickfusion/validation';
import { authenticate } from '../../middleware/auth.js';
import { avatarUpload } from '../../middleware/upload.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import {
  deleteMessageHandler,
  editMessageHandler,
  listMessagesHandler,
  markReadHandler,
  searchMessagesHandler,
  sendMessageHandler,
  serveAttachmentHandler,
  toggleReactionHandler,
  uploadAttachmentHandler,
} from './messages.controller.js';

export const messagesRouter: ExpressRouter = Router();

messagesRouter.get('/attachments/:filename', serveAttachmentHandler);
messagesRouter.get(
  '/conversation/:conversationId',
  authenticate,
  validateQuery(messageListQuerySchema),
  listMessagesHandler,
);
messagesRouter.get('/conversation/:conversationId/search', authenticate, searchMessagesHandler);
messagesRouter.post(
  '/conversation/:conversationId',
  authenticate,
  validateBody(sendMessageSchema),
  sendMessageHandler,
);
messagesRouter.post(
  '/conversation/:conversationId/attachment',
  authenticate,
  avatarUpload.single('attachment'),
  uploadAttachmentHandler,
);
messagesRouter.post('/conversation/:conversationId/read', authenticate, markReadHandler);
messagesRouter.patch('/:messageId', authenticate, validateBody(editMessageSchema), editMessageHandler);
messagesRouter.delete('/:messageId', authenticate, deleteMessageHandler);
messagesRouter.post(
  '/:messageId/reactions',
  authenticate,
  validateBody(messageReactionSchema),
  toggleReactionHandler,
);
