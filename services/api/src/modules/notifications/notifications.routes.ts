import { Router, type Router as ExpressRouter } from 'express';
import { notificationListQuerySchema } from '@flickfusion/validation';
import { authenticate } from '../../middleware/auth.js';
import { validateQuery } from '../../middleware/validate.js';
import {
  deleteNotificationHandler,
  listNotificationsHandler,
  markAllNotificationsReadHandler,
  markNotificationReadHandler,
  unreadNotificationCountHandler,
} from './notifications.controller.js';

export const notificationsRouter: ExpressRouter = Router();

notificationsRouter.get(
  '/',
  authenticate,
  validateQuery(notificationListQuerySchema),
  listNotificationsHandler,
);
notificationsRouter.get('/unread-count', authenticate, unreadNotificationCountHandler);
notificationsRouter.post('/read-all', authenticate, markAllNotificationsReadHandler);
notificationsRouter.post('/:notificationId/read', authenticate, markNotificationReadHandler);
notificationsRouter.delete('/:notificationId', authenticate, deleteNotificationHandler);
