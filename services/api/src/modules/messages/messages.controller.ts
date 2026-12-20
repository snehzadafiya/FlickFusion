import fs from 'node:fs/promises';
import type { NextFunction, Request, Response } from 'express';
import type { MessageListQuery } from '@flickfusion/validation';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../../lib/errors.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import {
  deleteConversationMessage,
  editConversationMessage,
  listConversationMessages,
  markConversationRead,
  resolveSafeAttachmentPath,
  searchConversationMessages,
  sendConversationMessage,
  sendImageAttachmentMessage,
  toggleMessageReaction,
} from './messages.service.js';

export async function listMessagesHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const query = (req as Request & { validatedQuery?: MessageListQuery }).validatedQuery!;
    const data = await listConversationMessages(
      String(req.params.conversationId ?? ''),
      req.auth.userId,
      query,
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function searchMessagesHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) throw new BadRequestError('Search query q is required');
    const messages = await searchConversationMessages(
      String(req.params.conversationId ?? ''),
      req.auth.userId,
      q,
    );
    res.status(200).json({ success: true, data: { messages } });
  } catch (err) {
    next(err);
  }
}

export async function sendMessageHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const message = await sendConversationMessage(
      String(req.params.conversationId ?? ''),
      req.auth.userId,
      req.body,
    );
    res.status(201).json({ success: true, data: { message } });
  } catch (err) {
    next(err);
  }
}

export async function uploadAttachmentHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    if (!req.file) throw new BadRequestError('Image attachment file is required', 'MISSING_FILE');
    const caption = typeof req.body.caption === 'string' ? req.body.caption : undefined;
    const replyToId = typeof req.body.replyToId === 'string' ? req.body.replyToId : undefined;
    const message = await sendImageAttachmentMessage(
      String(req.params.conversationId ?? ''),
      req.auth.userId,
      req.file,
      caption,
      replyToId,
    );
    res.status(201).json({ success: true, data: { message } });
  } catch (err) {
    next(err);
  }
}

export async function editMessageHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const message = await editConversationMessage(
      String(req.params.messageId ?? ''),
      req.auth.userId,
      req.body,
    );
    res.status(200).json({ success: true, data: { message } });
  } catch (err) {
    next(err);
  }
}

export async function deleteMessageHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await deleteConversationMessage(
      String(req.params.messageId ?? ''),
      req.auth.userId,
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function toggleReactionHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const message = await toggleMessageReaction(
      String(req.params.messageId ?? ''),
      req.auth.userId,
      req.body,
    );
    res.status(200).json({ success: true, data: { message } });
  } catch (err) {
    next(err);
  }
}

export async function markReadHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await markConversationRead(
      String(req.params.conversationId ?? ''),
      req.auth.userId,
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function serveAttachmentHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const abs = resolveSafeAttachmentPath(String(req.params.filename ?? ''));
    try {
      await fs.access(abs);
    } catch {
      throw new NotFoundError('Attachment not found');
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(abs);
  } catch (err) {
    next(err);
  }
}
