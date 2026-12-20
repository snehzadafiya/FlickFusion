import {
  SOCKET_EVENTS,
  type NotificationDto,
  type NotificationType,
} from '@flickfusion/shared-types';
import type { Prisma } from '@prisma/client';
import type { NotificationListQuery } from '@flickfusion/validation';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { toNotificationDto } from '../../lib/dto.js';
import { ForbiddenError, NotFoundError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { emitToUser } from '../../realtime/hub.js';

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  payload?: Record<string, unknown> | null;
}

async function dispatchExpoPushIfConfigured(
  userId: string,
  title: string,
  body: string,
  data?: Record<string, unknown> | null,
): Promise<void> {
  if (!env.isExpoPushConfigured || env.isTest) {
    return;
  }

  try {
    const [pref, devices] = await Promise.all([
      prisma.userPreference.findUnique({
        where: { userId },
        select: { pushNotifications: true },
      }),
      prisma.device.findMany({
        where: {
          userId,
          pushToken: { not: null },
        },
        select: { pushToken: true },
      }),
    ]);

    if (pref && !pref.pushNotifications) {
      return;
    }

    const tokens = Array.from(
      new Set(
        devices
          .map((d) => d.pushToken)
          .filter((t): t is string => Boolean(t && t.startsWith('ExponentPushToken['))),
      ),
    );
    if (tokens.length === 0) return;

    const messages = tokens.map((to) => ({
      to,
      sound: 'default',
      title,
      body,
      data: data ?? {},
    }));

    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(messages),
    });
    if (!res.ok) {
      logger.warn({ status: res.status, userId }, 'Expo push dispatch returned non-2xx');
    }
  } catch (err) {
    logger.warn(
      { userId, err: err instanceof Error ? err.message : String(err) },
      'Expo push dispatch skipped cleanly',
    );
  }
}

export async function notifyUser(input: CreateNotificationInput): Promise<NotificationDto | null> {
  try {
    const pref = await prisma.userPreference
      .findUnique({
        where: { userId: input.userId },
        select: { pushNotifications: true },
      })
      .catch(() => null);

    if (pref && !pref.pushNotifications && input.type === 'MESSAGE') {
      return null;
    }

    const row = await prisma.notification.create({
      data: {
        userId: input.userId,
        type: input.type,
        title: input.title.slice(0, 140),
        body: input.body.slice(0, 500),
        ...(input.payload ? { payload: input.payload as Prisma.InputJsonValue } : {}),
      },
    });

    const dto = toNotificationDto(row);
    emitToUser(input.userId, SOCKET_EVENTS.NOTIFICATION_NEW, dto);
    void dispatchExpoPushIfConfigured(input.userId, dto.title, dto.body, dto.payload);
    return dto;
  } catch (err) {
    logger.warn(
      { userId: input.userId, type: input.type, err: err instanceof Error ? err.message : String(err) },
      'Failed to persist notification cleanly',
    );
    return null;
  }
}

export async function listUserNotifications(
  userId: string,
  query: NotificationListQuery,
): Promise<{ notifications: NotificationDto[]; unreadCount: number }> {
  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: {
        userId,
        ...(query.unreadOnly ? { readAt: null } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: query.limit,
    }),
    prisma.notification.count({
      where: { userId, readAt: null },
    }),
  ]);

  return {
    notifications: rows.map(toNotificationDto),
    unreadCount,
  };
}

export async function getUnreadNotificationCount(userId: string): Promise<number> {
  return prisma.notification.count({
    where: { userId, readAt: null },
  });
}

export async function markNotificationRead(
  notificationId: string,
  userId: string,
): Promise<NotificationDto> {
  const existing = await prisma.notification.findUnique({ where: { id: notificationId } });
  if (!existing) throw new NotFoundError('Notification not found');
  if (existing.userId !== userId) {
    throw new ForbiddenError('Cannot modify another user’s notification');
  }

  const updated = existing.readAt
    ? existing
    : await prisma.notification.update({
        where: { id: notificationId },
        data: { readAt: new Date() },
      });

  return toNotificationDto(updated);
}

export async function markAllNotificationsRead(userId: string): Promise<{ markedCount: number }> {
  const res = await prisma.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
  return { markedCount: res.count };
}

export async function deleteNotification(notificationId: string, userId: string) {
  const existing = await prisma.notification.findUnique({ where: { id: notificationId } });
  if (!existing) throw new NotFoundError('Notification not found');
  if (existing.userId !== userId) {
    throw new ForbiddenError('Cannot delete another user’s notification');
  }
  await prisma.notification.delete({ where: { id: notificationId } });
  return { deleted: true };
}
