import type { NextFunction, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import {
  listActiveSessions,
  registerDevicePushToken,
  revokeUserSession,
} from './devices.service.js';

export async function listDevicesHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const sessions = await listActiveSessions(req.auth.userId, req.auth.sessionId);
    res.status(200).json({ success: true, data: { sessions } });
  } catch (err) {
    next(err);
  }
}

export async function registerPushTokenHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const { pushToken } = req.body as { pushToken: string };
    const data = await registerDevicePushToken(req.auth.userId, req.auth.sessionId, pushToken);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function revokeDeviceSessionHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const sessionId = String(req.params.sessionId ?? '');
    const data = await revokeUserSession(req.auth.userId, sessionId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
