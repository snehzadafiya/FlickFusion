import { toSessionDeviceDto } from '../../lib/dto.js';
import { ForbiddenError, NotFoundError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';

export async function listActiveSessions(userId: string, currentSessionId: string) {
  const sessions = await prisma.session.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    include: {
      device: true,
    },
    orderBy: {
      lastActiveAt: 'desc',
    },
  });

  return sessions.map((session) => toSessionDeviceDto(session, currentSessionId));
}

export async function registerDevicePushToken(
  userId: string,
  sessionId: string,
  pushToken: string,
) {
  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    select: { userId: true, deviceId: true, revokedAt: true },
  });
  if (!session || session.userId !== userId || session.revokedAt) {
    throw new NotFoundError('Active session not found');
  }

  await prisma.device.update({
    where: { id: session.deviceId },
    data: { pushToken },
  });

  return { registered: true };
}

export async function revokeUserSession(userId: string, sessionId: string) {
  const session = await prisma.session.findUnique({
    where: { id: sessionId },
  });

  if (!session) {
    throw new NotFoundError('Session not found');
  }

  if (session.userId !== userId) {
    throw new ForbiddenError('You cannot revoke another user’s session');
  }

  if (!session.revokedAt) {
    await prisma.session.update({
      where: { id: sessionId },
      data: {
        revokedAt: new Date(),
        revokeReason: 'REVOKED_BY_USER',
      },
    });
  }

  return { revoked: true };
}
