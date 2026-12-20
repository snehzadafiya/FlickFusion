import type { NextFunction, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import {
  createGroupConversation,
  createOrGetDirectConversation,
  getConversationById,
  listUserConversations,
} from './conversations.service.js';

export async function listConversationsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const conversations = await listUserConversations(req.auth.userId);
    res.status(200).json({ success: true, data: { conversations } });
  } catch (err) {
    next(err);
  }
}

export async function getConversationHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const conversation = await getConversationById(
      String(req.params.id ?? ''),
      req.auth.userId,
    );
    res.status(200).json({ success: true, data: { conversation } });
  } catch (err) {
    next(err);
  }
}

export async function createDirectConversationHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const conversation = await createOrGetDirectConversation(req.auth.userId, req.body);
    res.status(201).json({ success: true, data: { conversation } });
  } catch (err) {
    next(err);
  }
}

export async function createGroupConversationHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const conversation = await createGroupConversation(req.auth.userId, req.body);
    res.status(201).json({ success: true, data: { conversation } });
  } catch (err) {
    next(err);
  }
}
