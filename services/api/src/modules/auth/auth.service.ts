import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import type { AuthSessionResponseDto, DevicePlatform } from '@flickfusion/shared-types';
import type {
  ForgotPasswordInput,
  GoogleAuthInput,
  LoginInput,
  RegisterInput,
  ResendVerificationInput,
  ResetPasswordInput,
  VerifyEmailInput,
} from '@flickfusion/validation';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import {
  buildCompositeRefreshToken,
  generateOpaqueSecret,
  hashPassword,
  parseCompositeRefreshToken,
  sha256Hex,
  signAccessToken,
  timingSafeEqualHex,
  verifyPassword,
} from '../../lib/crypto.js';
import { toAuthUserDto, type UserWithRelations } from '../../lib/dto.js';
import {
  BadRequestError,
  ConflictError,
  IntegrationNotConfiguredError,
  NotFoundError,
  UnauthorizedError,
} from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { clearPresenceCache, setPresenceCache } from '../../lib/redis.js';

export interface RequestDeviceContext {
  deviceName?: string;
  platform?: DevicePlatform;
  ipAddress: string | null;
  userAgent: string | null;
}

const googleClient = env.GOOGLE_CLIENT_ID ? new OAuth2Client(env.GOOGLE_CLIENT_ID) : null;

function refreshExpiryDate(): Date {
  return new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000);
}

async function createSessionForUser(
  user: UserWithRelations,
  ctx: RequestDeviceContext,
): Promise<{
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}> {
  const sessionId = crypto.randomUUID();
  const tokenFamily = crypto.randomUUID();
  const rawSecret = generateOpaqueSecret(32);
  const compositeRefresh = buildCompositeRefreshToken(sessionId, rawSecret);
  const refreshTokenHash = sha256Hex(compositeRefresh);
  const expiresAt = refreshExpiryDate();

  const device = await prisma.device.create({
    data: {
      userId: user.id,
      deviceName: ctx.deviceName ?? inferDeviceName(ctx.userAgent, ctx.platform ?? 'WEB'),
      platform: ctx.platform ?? 'WEB',
      lastIp: ctx.ipAddress,
      userAgent: ctx.userAgent,
      lastSeenAt: new Date(),
    },
  });

  await prisma.session.create({
    data: {
      id: sessionId,
      userId: user.id,
      deviceId: device.id,
      refreshTokenHash,
      tokenFamily,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      expiresAt,
    },
  });

  await prisma.userProfile.updateMany({
    where: { userId: user.id },
    data: {
      presenceStatus: 'ONLINE',
      lastSeenAt: new Date(),
    },
  });

  await setPresenceCache(user.id, 'ONLINE');

  const signed = signAccessToken({
    userId: user.id,
    sessionId,
    role: user.role,
  });

  return {
    sessionId,
    accessToken: signed.token,
    refreshToken: compositeRefresh,
    expiresInSeconds: signed.expiresInSeconds,
  };
}

function inferDeviceName(userAgent: string | null, platform: DevicePlatform): string {
  if (!userAgent) {
    return `${platform} Client`;
  }
  if (userAgent.includes('Edg/')) return 'Microsoft Edge';
  if (userAgent.includes('Chrome/')) return 'Google Chrome';
  if (userAgent.includes('Firefox/')) return 'Mozilla Firefox';
  if (userAgent.includes('Safari/') && !userAgent.includes('Chrome/')) return 'Safari';
  if (userAgent.includes('Expo') || userAgent.includes('okhttp')) return 'FlickFusion Mobile';
  return `${platform} Device`;
}

async function createAuthToken(
  userId: string,
  type: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET',
  ttlMinutes: number,
): Promise<string> {
  const rawToken = generateOpaqueSecret(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

  await prisma.authToken.updateMany({
    where: { userId, type, usedAt: null },
    data: { usedAt: new Date() },
  });

  await prisma.authToken.create({
    data: {
      userId,
      type,
      tokenHash,
      expiresAt,
    },
  });

  return rawToken;
}

export async function registerUser(
  input: RegisterInput,
  ctx: RequestDeviceContext,
): Promise<AuthSessionResponseDto> {
  const existingEmail = await prisma.user.findUnique({ where: { email: input.email } });
  if (existingEmail) {
    throw new ConflictError('An account with this email already exists', 'EMAIL_IN_USE');
  }

  const existingUsername = await prisma.user.findUnique({ where: { username: input.username } });
  if (existingUsername) {
    throw new ConflictError('That username is already taken', 'USERNAME_IN_USE');
  }

  const passwordHash = await hashPassword(input.password);

  const user = await prisma.user.create({
    data: {
      email: input.email,
      username: input.username,
      passwordHash,
      emailVerified: false,
      role: 'USER',
      profile: {
        create: {
          displayName: input.displayName,
          presenceStatus: 'ONLINE',
          lastSeenAt: new Date(),
        },
      },
      preferences: {
        create: {},
      },
    },
    include: {
      profile: true,
      preferences: true,
    },
  });

  const verificationToken = await createAuthToken(user.id, 'EMAIL_VERIFICATION', 60 * 24);
  const session = await createSessionForUser(user, {
    ...ctx,
    deviceName: input.deviceName ?? ctx.deviceName,
    platform: input.platform ?? ctx.platform,
  });

  logger.info({ userId: user.id }, 'Registered new FlickFusion user');

  return {
    user: toAuthUserDto(user),
    sessionId: session.sessionId,
    tokens: {
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresInSeconds: session.expiresInSeconds,
    },
    ...(env.NODE_ENV !== 'production' ? { devEmailVerificationToken: verificationToken } : {}),
  };
}

export async function loginUser(
  input: LoginInput,
  ctx: RequestDeviceContext,
): Promise<AuthSessionResponseDto> {
  const normalized = input.emailOrUsername.trim().toLowerCase();
  const user = await prisma.user.findFirst({
    where: {
      OR: [{ email: normalized }, { username: normalized }],
      deletedAt: null,
    },
    include: {
      profile: true,
      preferences: true,
    },
  });

  if (!user || !user.passwordHash) {
    throw new UnauthorizedError('Invalid credentials', 'INVALID_CREDENTIALS');
  }

  if (!user.isActive) {
    throw new UnauthorizedError('This account has been deactivated', 'ACCOUNT_DISABLED');
  }

  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) {
    throw new UnauthorizedError('Invalid credentials', 'INVALID_CREDENTIALS');
  }

  const session = await createSessionForUser(user, {
    ...ctx,
    deviceName: input.deviceName ?? ctx.deviceName,
    platform: input.platform ?? ctx.platform,
  });

  return {
    user: toAuthUserDto(user),
    sessionId: session.sessionId,
    tokens: {
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresInSeconds: session.expiresInSeconds,
    },
  };
}

export async function loginWithGoogle(
  input: GoogleAuthInput,
  ctx: RequestDeviceContext,
): Promise<AuthSessionResponseDto> {
  if (!googleClient || !env.GOOGLE_CLIENT_ID) {
    throw new IntegrationNotConfiguredError(
      'Google OAuth is not configured on this server (missing GOOGLE_CLIENT_ID).',
      'GOOGLE_OAUTH_NOT_CONFIGURED',
    );
  }

  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken: input.idToken,
      audience: env.GOOGLE_CLIENT_ID,
    });
    payload = ticket.getPayload();
  } catch {
    throw new UnauthorizedError('Invalid Google ID token', 'INVALID_GOOGLE_TOKEN');
  }

  if (!payload || !payload.sub || !payload.email) {
    throw new UnauthorizedError('Google account payload is missing required fields', 'INVALID_GOOGLE_TOKEN');
  }

  const email = payload.email.toLowerCase();
  let user = await prisma.user.findFirst({
    where: {
      OR: [{ googleId: payload.sub }, { email }],
      deletedAt: null,
    },
    include: {
      profile: true,
      preferences: true,
    },
  });

  if (user) {
    if (!user.isActive) {
      throw new UnauthorizedError('This account has been deactivated', 'ACCOUNT_DISABLED');
    }
    if (!user.googleId || (!user.emailVerified && payload.email_verified)) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          googleId: user.googleId ?? payload.sub,
          emailVerified: user.emailVerified || Boolean(payload.email_verified),
        },
        include: {
          profile: true,
          preferences: true,
        },
      });
    }
  } else {
    const baseUsername = (email.split('@')[0] ?? 'flickuser')
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .replace(/^[^a-zA-Z]+/, 'u')
      .slice(0, 18);
    const candidateUsername = `${baseUsername}_${crypto.randomBytes(2).toString('hex')}`;

    user = await prisma.user.create({
      data: {
        email,
        username: candidateUsername,
        googleId: payload.sub,
        emailVerified: Boolean(payload.email_verified),
        role: 'USER',
        profile: {
          create: {
            displayName: payload.name ?? candidateUsername,
            avatarUrl: payload.picture ?? null,
            presenceStatus: 'ONLINE',
            lastSeenAt: new Date(),
          },
        },
        preferences: {
          create: {},
        },
      },
      include: {
        profile: true,
        preferences: true,
      },
    });
  }

  const session = await createSessionForUser(user, {
    ...ctx,
    deviceName: input.deviceName ?? ctx.deviceName,
    platform: input.platform ?? ctx.platform,
  });

  return {
    user: toAuthUserDto(user),
    sessionId: session.sessionId,
    tokens: {
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresInSeconds: session.expiresInSeconds,
    },
  };
}

export async function verifyEmailToken(input: VerifyEmailInput) {
  const tokenHash = sha256Hex(input.token);
  const record = await prisma.authToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: {
          profile: true,
          preferences: true,
        },
      },
    },
  });

  if (!record || record.type !== 'EMAIL_VERIFICATION') {
    throw new BadRequestError('Invalid email verification token', 'INVALID_VERIFICATION_TOKEN');
  }
  if (record.usedAt) {
    throw new BadRequestError('Verification token has already been used', 'TOKEN_ALREADY_USED');
  }
  if (record.expiresAt <= new Date()) {
    throw new BadRequestError('Verification token has expired', 'TOKEN_EXPIRED');
  }

  const [, updatedUser] = await prisma.$transaction([
    prisma.authToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
    prisma.user.update({
      where: { id: record.userId },
      data: { emailVerified: true },
      include: {
        profile: true,
        preferences: true,
      },
    }),
  ]);

  return {
    verified: true,
    user: toAuthUserDto(updatedUser),
  };
}

export async function resendVerificationToken(input: ResendVerificationInput) {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (!user || user.deletedAt || user.emailVerified) {
    return { sent: true };
  }

  const token = await createAuthToken(user.id, 'EMAIL_VERIFICATION', 60 * 24);
  return {
    sent: true,
    ...(env.NODE_ENV !== 'production' ? { devEmailVerificationToken: token } : {}),
  };
}

export async function requestPasswordReset(input: ForgotPasswordInput) {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (!user || user.deletedAt || !user.isActive) {
    return { sent: true };
  }

  const token = await createAuthToken(user.id, 'PASSWORD_RESET', 30);
  return {
    sent: true,
    ...(env.NODE_ENV !== 'production' ? { devPasswordResetToken: token } : {}),
  };
}

export async function resetPasswordWithToken(input: ResetPasswordInput) {
  const tokenHash = sha256Hex(input.token);
  const record = await prisma.authToken.findUnique({
    where: { tokenHash },
  });

  if (!record || record.type !== 'PASSWORD_RESET') {
    throw new BadRequestError('Invalid password reset token', 'INVALID_RESET_TOKEN');
  }
  if (record.usedAt) {
    throw new BadRequestError('Password reset token has already been used', 'TOKEN_ALREADY_USED');
  }
  if (record.expiresAt <= new Date()) {
    throw new BadRequestError('Password reset token has expired', 'TOKEN_EXPIRED');
  }

  const newPasswordHash = await hashPassword(input.newPassword);

  await prisma.$transaction([
    prisma.authToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
    prisma.user.update({
      where: { id: record.userId },
      data: { passwordHash: newPasswordHash },
    }),
    prisma.session.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: 'PASSWORD_RESET' },
    }),
  ]);

  return { reset: true };
}

export async function rotateRefreshToken(
  rawRefreshToken: string,
  ctx: { ipAddress: string | null; userAgent: string | null },
): Promise<AuthSessionResponseDto> {
  const parsed = parseCompositeRefreshToken(rawRefreshToken);
  if (!parsed) {
    throw new UnauthorizedError('Invalid refresh token format', 'INVALID_REFRESH_TOKEN');
  }

  const session = await prisma.session.findUnique({
    where: { id: parsed.sessionId },
    include: {
      user: {
        include: {
          profile: true,
          preferences: true,
        },
      },
    },
  });

  if (!session) {
    throw new UnauthorizedError('Refresh session not found', 'INVALID_REFRESH_TOKEN');
  }

  const incomingHash = sha256Hex(rawRefreshToken);
  const hashMatches = timingSafeEqualHex(incomingHash, session.refreshTokenHash);

  if (!hashMatches) {
    // Token reuse / replay detection: revoke entire token family immediately
    await prisma.session.updateMany({
      where: { tokenFamily: session.tokenFamily, revokedAt: null },
      data: {
        revokedAt: new Date(),
        revokeReason: 'REFRESH_TOKEN_REUSE_DETECTED',
      },
    });
    logger.warn(
      { userId: session.userId, tokenFamily: session.tokenFamily },
      'Detected refresh token replay; revoked token family',
    );
    throw new UnauthorizedError(
      'Refresh token reuse detected. Please sign in again.',
      'TOKEN_REUSE_DETECTED',
    );
  }

  if (session.revokedAt !== null) {
    throw new UnauthorizedError('Session has been revoked', 'SESSION_REVOKED');
  }

  if (session.expiresAt <= new Date()) {
    throw new UnauthorizedError('Refresh token has expired', 'REFRESH_TOKEN_EXPIRED');
  }

  if (!session.user.isActive || session.user.deletedAt !== null) {
    throw new UnauthorizedError('Account is inactive', 'ACCOUNT_DISABLED');
  }

  const nextSecret = generateOpaqueSecret(32);
  const nextRefreshToken = buildCompositeRefreshToken(session.id, nextSecret);
  const nextHash = sha256Hex(nextRefreshToken);
  const nextExpiresAt = refreshExpiryDate();

  await prisma.$transaction([
    prisma.session.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: nextHash,
        lastActiveAt: new Date(),
        expiresAt: nextExpiresAt,
        ipAddress: ctx.ipAddress ?? session.ipAddress,
        userAgent: ctx.userAgent ?? session.userAgent,
      },
    }),
    prisma.device.update({
      where: { id: session.deviceId },
      data: {
        lastSeenAt: new Date(),
        lastIp: ctx.ipAddress ?? undefined,
      },
    }),
  ]);

  const signed = signAccessToken({
    userId: session.user.id,
    sessionId: session.id,
    role: session.user.role,
  });

  return {
    user: toAuthUserDto(session.user),
    sessionId: session.id,
    tokens: {
      accessToken: signed.token,
      refreshToken: nextRefreshToken,
      expiresInSeconds: signed.expiresInSeconds,
    },
  };
}

export async function logoutSession(params: {
  sessionId?: string;
  rawRefreshToken?: string;
}): Promise<void> {
  let targetSessionId = params.sessionId;
  if (!targetSessionId && params.rawRefreshToken) {
    const parsed = parseCompositeRefreshToken(params.rawRefreshToken);
    targetSessionId = parsed?.sessionId;
  }
  if (!targetSessionId) {
    return;
  }

  const session = await prisma.session.findUnique({
    where: { id: targetSessionId },
    select: { id: true, userId: true, revokedAt: true },
  });
  if (!session || session.revokedAt !== null) {
    return;
  }

  await prisma.session.update({
    where: { id: session.id },
    data: { revokedAt: new Date(), revokeReason: 'USER_LOGOUT' },
  });

  const remainingActive = await prisma.session.count({
    where: { userId: session.userId, revokedAt: null, expiresAt: { gt: new Date() } },
  });

  if (remainingActive === 0) {
    await prisma.userProfile.updateMany({
      where: { userId: session.userId },
      data: { presenceStatus: 'OFFLINE', lastSeenAt: new Date() },
    });
    await clearPresenceCache(session.userId);
  }
}

export async function logoutAllSessions(userId: string): Promise<number> {
  const result = await prisma.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date(), revokeReason: 'USER_LOGOUT_ALL' },
  });

  await prisma.userProfile.updateMany({
    where: { userId },
    data: { presenceStatus: 'OFFLINE', lastSeenAt: new Date() },
  });
  await clearPresenceCache(userId);

  return result.count;
}

export async function getCurrentUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      profile: true,
      preferences: true,
    },
  });
  if (!user || user.deletedAt || !user.isActive) {
    throw new NotFoundError('User not found');
  }
  return toAuthUserDto(user);
}
