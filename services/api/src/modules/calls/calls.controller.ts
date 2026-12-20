import type { NextFunction, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import {
  acceptCallSession,
  declineCallSession,
  endCallSession,
  getIceServersConfig,
  listActiveCallsForUser,
  startCallSession,
} from './calls.service.js';

export async function getIceConfigHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const config = getIceServersConfig();
    res.status(200).json({ success: true, data: config });
  } catch (err) {
    next(err);
  }
}

export async function listActiveCallsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const calls = await listActiveCallsForUser(req.auth.userId);
    res.status(200).json({ success: true, data: { calls } });
  } catch (err) {
    next(err);
  }
}

export async function startCallHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const call = await startCallSession(req.auth.userId, req.body);
    res.status(201).json({ success: true, data: { call } });
  } catch (err) {
    next(err);
  }
}

export async function acceptCallHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const call = await acceptCallSession(String(req.params.callId ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data: { call } });
  } catch (err) {
    next(err);
  }
}

export async function declineCallHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const call = await declineCallSession(String(req.params.callId ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data: { call } });
  } catch (err) {
    next(err);
  }
}

export async function endCallHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const call = await endCallSession(String(req.params.callId ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data: { call } });
  } catch (err) {
    next(err);
  }
}
