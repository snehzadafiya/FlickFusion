import type { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env.js';
import { UnauthorizedError } from '../../lib/errors.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import {
  getCurrentUser,
  loginUser,
  loginWithGoogle,
  logoutAllSessions,
  logoutSession,
  registerUser,
  requestPasswordReset,
  resendVerificationToken,
  resetPasswordWithToken,
  rotateRefreshToken,
  verifyEmailToken,
  type RequestDeviceContext,
} from './auth.service.js';

const REFRESH_COOKIE_NAME = 'ff_refresh_token';

function extractDeviceContext(req: Request): RequestDeviceContext {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get('user-agent') ?? null,
  };
}

function getRefreshCookieOptions() {
  return {
    httpOnly: true,
    sameSite: (env.useCrossSiteCookies ? 'none' : 'lax') as 'none' | 'lax',
    secure: env.useCrossSiteCookies || env.isProduction,
    path: '/api/auth',
  };
}

function setRefreshCookie(res: Response, refreshToken: string) {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...getRefreshCookieOptions(),
    maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions());
}

function formatSessionResponse(req: Request, res: Response, session: Awaited<ReturnType<typeof loginUser>>) {
  const isWebCookieTransport = req.get('x-client-transport') === 'web-cookie';
  if (session.tokens.refreshToken) {
    setRefreshCookie(res, session.tokens.refreshToken);
  }

  return {
    ...session,
    tokens: {
      accessToken: session.tokens.accessToken,
      expiresInSeconds: session.tokens.expiresInSeconds,
      ...(isWebCookieTransport ? {} : { refreshToken: session.tokens.refreshToken }),
    },
  };
}

export async function registerHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const session = await registerUser(req.body, extractDeviceContext(req));
    const responsePayload = formatSessionResponse(req, res, session);
    res.status(201).json({ success: true, data: responsePayload });
  } catch (err) {
    next(err);
  }
}

export async function loginHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const session = await loginUser(req.body, extractDeviceContext(req));
    const responsePayload = formatSessionResponse(req, res, session);
    res.status(200).json({ success: true, data: responsePayload });
  } catch (err) {
    next(err);
  }
}

export async function googleAuthHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const session = await loginWithGoogle(req.body, extractDeviceContext(req));
    const responsePayload = formatSessionResponse(req, res, session);
    res.status(200).json({ success: true, data: responsePayload });
  } catch (err) {
    next(err);
  }
}

export async function verifyEmailHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await verifyEmailToken(req.body);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function resendVerificationHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await resendVerificationToken(req.body);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function forgotPasswordHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await requestPasswordReset(req.body);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function resetPasswordHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await resetPasswordWithToken(req.body);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function refreshHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    const bodyToken = req.body?.refreshToken as string | undefined;
    const rawRefreshToken = bodyToken ?? cookieToken;

    if (!rawRefreshToken) {
      throw new UnauthorizedError('Refresh token is required', 'MISSING_REFRESH_TOKEN');
    }

    const session = await rotateRefreshToken(rawRefreshToken, {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
    });
    const responsePayload = formatSessionResponse(req, res, session);
    res.status(200).json({ success: true, data: responsePayload });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      clearRefreshCookie(res);
    }
    next(err);
  }
}

export async function logoutHandler(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    const bodyToken = req.body?.refreshToken as string | undefined;

    await logoutSession({
      sessionId: req.auth?.sessionId,
      rawRefreshToken: bodyToken ?? cookieToken,
    });
    clearRefreshCookie(res);
    res.status(200).json({ success: true, data: { loggedOut: true } });
  } catch (err) {
    next(err);
  }
}

export async function logoutAllHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) {
      throw new UnauthorizedError();
    }
    const revokedCount = await logoutAllSessions(req.auth.userId);
    clearRefreshCookie(res);
    res.status(200).json({ success: true, data: { revokedCount } });
  } catch (err) {
    next(err);
  }
}

export async function meHandler(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    if (!req.auth) {
      throw new UnauthorizedError();
    }
    const user = await getCurrentUser(req.auth.userId);
    res.status(200).json({
      success: true,
      data: {
        user,
        sessionId: req.auth.sessionId,
      },
    });
  } catch (err) {
    next(err);
  }
}
