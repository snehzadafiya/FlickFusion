import type { NextFunction, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import {
  askMovieAssistant,
  getAiJobForUser,
  getAiStatus,
  listAiJobsForUser,
  listModerationQueue,
  moderateChatText,
  reindexMediaTranscripts,
  reviewModerationReport,
  runSemanticSceneSearch,
  startSubtitleGenerationJob,
  submitReportAppeal,
  translateSubtitleTrack,
} from './ai.service.js';

export async function getAiStatusHandler(_req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const data = await getAiStatus();
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listAiJobsHandler(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const mediaId = typeof req.query.mediaId === 'string' ? req.query.mediaId : undefined;
    const jobs = await listAiJobsForUser(req.auth.userId, mediaId);
    res.status(200).json({ success: true, data: { jobs } });
  } catch (err) {
    next(err);
  }
}

export async function getAiJobHandler(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const job = await getAiJobForUser(String(req.params.jobId ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data: { job } });
  } catch (err) {
    next(err);
  }
}

export async function generateSubtitlesHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const job = await startSubtitleGenerationJob(req.auth.userId, req.body);
    res.status(202).json({ success: true, data: { job } });
  } catch (err) {
    next(err);
  }
}

export async function translateSubtitlesHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await translateSubtitleTrack(req.auth.userId, req.body);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function aiAssistantHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await askMovieAssistant(req.auth.userId, req.body);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function semanticSearchHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await runSemanticSceneSearch(req.auth.userId, req.body);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function indexEmbeddingsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await reindexMediaTranscripts(req.auth.userId, String(req.params.mediaId ?? ''));
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function moderateChatHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await moderateChatText(String((req.body as { content: string }).content));
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function appealReportHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const report = await submitReportAppeal(
      req.auth.userId,
      String(req.params.reportId ?? ''),
      req.body,
    );
    res.status(200).json({ success: true, data: { report } });
  } catch (err) {
    next(err);
  }
}

export async function listModerationQueueHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const reports = await listModerationQueue(req.auth.role, req.auth.userId);
    res.status(200).json({ success: true, data: { reports } });
  } catch (err) {
    next(err);
  }
}

export async function reviewModerationReportHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const report = await reviewModerationReport(
      req.auth.role,
      String(req.params.reportId ?? ''),
      req.body,
    );
    res.status(200).json({ success: true, data: { report } });
  } catch (err) {
    next(err);
  }
}
