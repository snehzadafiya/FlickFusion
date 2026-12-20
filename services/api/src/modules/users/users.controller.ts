import fs from 'node:fs/promises';
import type { NextFunction, Request, Response } from 'express';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../../lib/errors.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import {
  deleteMyAccount,
  exportPersonalData,
  getMyProfile,
  getPublicProfileByUsername,
  resolveSafeAvatarPath,
  updateMyAvatar,
  updateMyProfile,
  updateMyStatus,
} from './users.service.js';

export async function getMyProfileHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await getMyProfile(req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateMyProfileHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await updateMyProfile(req.auth.userId, req.body);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateMyStatusHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await updateMyStatus(req.auth.userId, req.body);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function uploadAvatarHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    if (!req.file) {
      throw new BadRequestError('Avatar image file is required', 'MISSING_FILE');
    }
    const data = await updateMyAvatar(req.auth.userId, req.file);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function serveAvatarHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const filePath = resolveSafeAvatarPath(String(req.params.filename ?? ''));
    try {
      await fs.access(filePath);
    } catch {
      throw new NotFoundError('Avatar image not found');
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(filePath);
  } catch (err) {
    next(err);
  }
}

export async function getPublicProfileHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    const username = String(req.params.username ?? '');
    const data = await getPublicProfileByUsername(username, req.auth?.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function exportDataHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await exportPersonalData(req.auth.userId);
    res.setHeader('Content-Disposition', 'attachment; filename="flickfusion-personal-data.json"');
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function deleteAccountHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await deleteMyAccount(req.auth.userId, req.body);
    res.clearCookie('ff_refresh_token', { path: '/api/auth' });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
