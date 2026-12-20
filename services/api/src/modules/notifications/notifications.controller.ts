import type { NextFunction, Request, Response } from 'express';
import type { NotificationListQuery } from '@flickfusion/validation';
import { UnauthorizedError } from '../../lib/errors.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import {
  deleteNotification,
  getUnreadNotificationCount,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './notifications.service.js';

export async function listNotificationsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const query = (req as Request & { validatedQuery?: NotificationListQuery }).validatedQuery!;
    const data = await listUserNotifications(req.auth.userId, query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function unreadNotificationCountHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const unreadCount = await getUnreadNotificationCount(req.auth.userId);
    res.status(200).json({ success: true, data: { unreadCount } });
  } catch (err) {
    next(err);
  }
}

export async function markNotificationReadHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const notification = await markNotificationRead(
      String(req.params.notificationId ?? ''),
      req.auth.userId,
    );
    res.status(200).json({ success: true, data: { notification } });
  } catch (err) {
    next(err);
  }
}

export async function markAllNotificationsReadHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await markAllNotificationsRead(req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function deleteNotificationHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await deleteNotification(String(req.params.notificationId ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
