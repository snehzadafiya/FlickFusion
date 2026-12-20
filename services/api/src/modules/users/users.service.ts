import fs from 'node:fs/promises';
import path from 'node:path';
import type { DeleteAccountInput, UpdateProfileInput, UpdateStatusInput } from '@flickfusion/validation';
import { env } from '../../config/env.js';
import { verifyPassword } from '../../lib/crypto.js';
import { toAuthUserDto, toPublicUserProfileDto, toUserProfileDto } from '../../lib/dto.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { clearPresenceCache, setPresenceCache } from '../../lib/redis.js';
import { saveValidatedAvatar } from '../../middleware/upload.js';

export async function getMyProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { profile: true, preferences: true },
  });
  if (!user || user.deletedAt || !user.isActive) {
    throw new NotFoundError('User not found');
  }
  return toAuthUserDto(user);
}

export async function updateMyProfile(userId: string, input: UpdateProfileInput) {
  if (input.username) {
    const conflict = await prisma.user.findFirst({
      where: {
        username: input.username,
        id: { not: userId },
      },
    });
    if (conflict) {
      throw new ConflictError('That username is already taken', 'USERNAME_IN_USE');
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (input.username) {
      await tx.user.update({
        where: { id: userId },
        data: { username: input.username },
      });
    }

    await tx.userProfile.upsert({
      where: { userId },
      update: {
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        ...(input.bio !== undefined ? { bio: input.bio } : {}),
      },
      create: {
        userId,
        displayName: input.displayName ?? 'FlickFusion Member',
        bio: input.bio ?? null,
      },
    });

    return tx.user.findUniqueOrThrow({
      where: { id: userId },
      include: { profile: true, preferences: true },
    });
  });

  return {
    user: toAuthUserDto(updated),
    profile: toUserProfileDto(updated.profile!),
  };
}

export async function updateMyStatus(userId: string, input: UpdateStatusInput) {
  const profile = await prisma.userProfile.update({
    where: { userId },
    data: {
      presenceStatus: input.presenceStatus,
      lastSeenAt: new Date(),
    },
  });

  await setPresenceCache(userId, input.presenceStatus);
  return { profile: toUserProfileDto(profile) };
}

export async function updateMyAvatar(userId: string, file: Express.Multer.File) {
  const existingProfile = await prisma.userProfile.findUnique({ where: { userId } });
  const fileName = await saveValidatedAvatar(file);
  const avatarUrl = `/api/users/avatars/${fileName}`;

  const profile = await prisma.userProfile.update({
    where: { userId },
    data: { avatarUrl },
  });

  if (existingProfile?.avatarUrl?.startsWith('/api/users/avatars/')) {
    const oldFileName = existingProfile.avatarUrl.replace('/api/users/avatars/', '');
    if (/^[a-f0-9-]+\.(jpg|png|webp)$/i.test(oldFileName)) {
      const oldAbs = path.resolve(env.avatarStorageAbsPath, oldFileName);
      if (oldAbs.startsWith(env.avatarStorageAbsPath + path.sep)) {
        await fs.unlink(oldAbs).catch(() => undefined);
      }
    }
  }

  return {
    avatarUrl,
    profile: toUserProfileDto(profile),
  };
}

export function resolveSafeAvatarPath(fileName: string): string {
  if (!/^[a-f0-9-]+\.(jpg|png|webp)$/i.test(fileName)) {
    throw new BadRequestError('Invalid avatar filename', 'INVALID_FILENAME');
  }
  const resolved = path.resolve(env.avatarStorageAbsPath, fileName);
  if (!resolved.startsWith(env.avatarStorageAbsPath + path.sep)) {
    throw new BadRequestError('Invalid avatar path', 'INVALID_PATH');
  }
  return resolved;
}

export async function getPublicProfileByUsername(username: string, viewerUserId?: string) {
  const normalized = username.trim().toLowerCase();
  const target = await prisma.user.findUnique({
    where: { username: normalized },
    include: { profile: true, preferences: true },
  });

  if (!target || target.deletedAt || !target.isActive) {
    throw new NotFoundError('User profile not found');
  }

  if (viewerUserId && viewerUserId !== target.id) {
    const blocked = await prisma.blockedUser.findFirst({
      where: {
        OR: [
          { blockerId: target.id, blockedId: viewerUserId },
          { blockerId: viewerUserId, blockedId: target.id },
        ],
      },
    });
    if (blocked) {
      throw new NotFoundError('User profile not found');
    }
  }

  const isOwner = viewerUserId === target.id;
  let isFriend = false;
  if (viewerUserId && !isOwner) {
    const [userAId, userBId] =
      viewerUserId < target.id ? [viewerUserId, target.id] : [target.id, viewerUserId];
    const friendship = await prisma.friendship.findUnique({
      where: { userAId_userBId: { userAId, userBId } },
    });
    isFriend = Boolean(friendship);
  }

  return toPublicUserProfileDto(target, { isOwner, isFriend });
}

export async function exportPersonalData(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      profile: true,
      preferences: true,
      devices: {
        select: {
          id: true,
          deviceName: true,
          platform: true,
          lastSeenAt: true,
          createdAt: true,
        },
      },
      sessions: {
        select: {
          id: true,
          ipAddress: true,
          userAgent: true,
          lastActiveAt: true,
          expiresAt: true,
          revokedAt: true,
          createdAt: true,
        },
      },
      collections: { include: { items: true } },
      playlists: { include: { items: true } },
      watchHistory: true,
      favourites: true,
      ratings: true,
      notifications: true,
    },
  });

  if (!user || user.deletedAt) {
    throw new NotFoundError('User not found');
  }

  return {
    exportedAt: new Date().toISOString(),
    account: {
      id: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
      emailVerified: user.emailVerified,
      googleConnected: Boolean(user.googleId),
      createdAt: user.createdAt.toISOString(),
    },
    profile: user.profile ? toUserProfileDto(user.profile) : null,
    preferences: user.preferences,
    devices: user.devices,
    sessions: user.sessions,
    collections: user.collections,
    playlists: user.playlists,
    watchHistory: user.watchHistory,
    favourites: user.favourites,
    ratings: user.ratings,
    notifications: user.notifications,
  };
}

export async function deleteMyAccount(userId: string, input: DeleteAccountInput) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { profile: true },
  });

  if (!user || user.deletedAt) {
    throw new NotFoundError('User not found');
  }

  if (user.passwordHash) {
    if (!input.password) {
      throw new UnauthorizedError('Password is required to delete your account', 'PASSWORD_REQUIRED');
    }
    const valid = await verifyPassword(user.passwordHash, input.password);
    if (!valid) {
      throw new UnauthorizedError('Incorrect password', 'INVALID_CREDENTIALS');
    }
  }

  if (user.profile?.avatarUrl?.startsWith('/api/users/avatars/')) {
    const fileName = user.profile.avatarUrl.replace('/api/users/avatars/', '');
    if (/^[a-f0-9-]+\.(jpg|png|webp)$/i.test(fileName)) {
      const abs = path.resolve(env.avatarStorageAbsPath, fileName);
      if (abs.startsWith(env.avatarStorageAbsPath + path.sep)) {
        await fs.unlink(abs).catch(() => undefined);
      }
    }
  }

  await prisma.user.delete({ where: { id: userId } });
  await clearPresenceCache(userId);

  return { deleted: true };
}
