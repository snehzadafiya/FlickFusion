import type { NextFunction, Request, Response } from 'express';
import {
  updateSubtitleContentSchema,
  uploadSubtitleMetaSchema,
} from '@flickfusion/validation';
import { BadRequestError, UnauthorizedError } from '../../lib/errors.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import {
  deleteSubtitle,
  getEditableSubtitleContent,
  getSubtitleFilePayload,
  listSubtitlesForMedia,
  updateSubtitleContent,
  uploadSubtitleFile,
} from './subtitles.service.js';

export async function listMediaSubtitlesHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const subtitles = await listSubtitlesForMedia(
      String(req.params.mediaId ?? ''),
      req.auth.userId,
    );
    res.status(200).json({ success: true, data: { subtitles } });
  } catch (err) {
    next(err);
  }
}

export async function uploadSubtitleHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    if (!req.file) throw new BadRequestError('Subtitle file (.srt or .vtt) is required', 'MISSING_FILE');

    const meta = uploadSubtitleMetaSchema.safeParse(req.body);
    if (!meta.success) {
      throw new BadRequestError(
        meta.error.issues[0]?.message ?? 'Invalid subtitle metadata',
        'VALIDATION_ERROR',
      );
    }

    const subtitle = await uploadSubtitleFile({
      mediaId: String(req.params.mediaId ?? ''),
      userId: req.auth.userId,
      file: req.file,
      meta: meta.data,
    });
    res.status(201).json({ success: true, data: { subtitle } });
  } catch (err) {
    next(err);
  }
}

export async function serveSubtitleFileHandler(
  req: AuthenticatedRequest & Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token : undefined;
    const { content } = await getSubtitleFilePayload(String(req.params.subtitleId ?? ''), {
      userId: req.auth?.userId,
      streamToken: token,
    });
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.status(200).send(content);
  } catch (err) {
    next(err);
  }
}

export async function deleteSubtitleHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await deleteSubtitle(String(req.params.subtitleId ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getSubtitleContentHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await getEditableSubtitleContent(
      String(req.params.subtitleId ?? ''),
      req.auth.userId,
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateSubtitleContentHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const parsed = updateSubtitleContentSchema.parse(req.body);
    const subtitle = await updateSubtitleContent(
      String(req.params.subtitleId ?? ''),
      req.auth.userId,
      parsed,
    );
    res.status(200).json({ success: true, data: { subtitle } });
  } catch (err) {
    next(err);
  }
}
