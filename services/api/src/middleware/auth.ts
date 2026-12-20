import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '@flickfusion/shared-types';
import { env } from '../config/env.js';
import { verifyAccessToken } from '../lib/crypto.js';
import { ForbiddenError, UnauthorizedError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';

export interface AuthenticatedRequest extends Request {
  auth?: {
    userId: string;
    sessionId: string;
    role: UserRole;
  };
}

export async function verifyActiveSessionToken(token: string): Promise<{
  userId: string;
  sessionId: string;
  role: UserRole;
}> {
  let claims;
  try {
    claims = verifyAccessToken(token);
  } catch {
    throw new UnauthorizedError('Access token is invalid or expired', 'INVALID_TOKEN');
  }

  const session = await prisma.session.findUnique({
    where: { id: claims.sid },
    select: {
      id: true,
      userId: true,
      revokedAt: true,
      expiresAt: true,
      user: {
        select: {
          isActive: true,
          deletedAt: true,
          role: true,
        },
      },
    },
  });

  if (
    !session ||
    session.userId !== claims.sub ||
    session.revokedAt !== null ||
    session.expiresAt <= new Date() ||
    !session.user.isActive ||
    session.user.deletedAt !== null
  ) {
    throw new UnauthorizedError('Session is no longer active', 'SESSION_REVOKED');
  }

  return {
    userId: claims.sub,
    sessionId: claims.sid,
    role: session.user.role,
  };
}

export async function authenticate(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing or invalid Authorization header', 'MISSING_TOKEN');
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      throw new UnauthorizedError('Missing access token', 'MISSING_TOKEN');
    }

    req.auth = await verifyActiveSessionToken(token);
    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalAuthenticate(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return next();
  }
  return authenticate(req, res, next);
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    if (!req.auth) {
      return next(new UnauthorizedError('Authentication required'));
    }
    if (!allowedRoles.includes(req.auth.role)) {
      return next(new ForbiddenError('Insufficient role permissions'));
    }
    return next();
  };
}

/**
 * Validates Origin/Referer on cookie-authenticated endpoints (refresh, logout)
 * to protect against cross-site request forgery.
 */
export function requireSameOriginForCookies(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const hasRefreshCookie = Boolean(req.cookies?.ff_refresh_token);
  if (!hasRefreshCookie) {
    return next();
  }

  const origin = req.headers.origin;
  const referer = req.headers.referer;
  if (!origin && !referer) {
    return next();
  }

  const sourceOrigin = origin ?? (referer ? new URL(referer).origin : '');
  const allowed = env.corsOrigins.includes(sourceOrigin) || sourceOrigin === env.WEB_APP_URL;

  if (!allowed) {
    return next(new ForbiddenError('Cross-origin cookie request rejected', 'CSRF_ORIGIN_MISMATCH'));
  }

  return next();
}
