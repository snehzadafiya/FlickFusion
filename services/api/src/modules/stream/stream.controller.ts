import fs from 'node:fs/promises';
import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import { pipeFileStream } from '../../lib/streamPipe.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import {
  getRemoteRelayPayload,
  getStreamAccessForMedia,
  getUploadedFileRangeInfo,
  parseHttpRange,
  resolveHlsAsset,
  verifyHostStreamAccess,
} from './stream.service.js';

export async function getStreamAccessHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const sourceId = typeof req.query.sourceId === 'string' ? req.query.sourceId : undefined;
    const rawMode = typeof req.query.mode === 'string' ? req.query.mode : 'auto';
    const mode = rawMode === 'relay' || rawMode === 'lan' ? rawMode : 'auto';
    const data = await getStreamAccessForMedia(
      String(req.params.mediaId ?? ''),
      req.auth.userId,
      sourceId,
      { mode },
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function streamFileRangeHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    if (!token) throw new UnauthorizedError('Missing stream token');

    const { absPath, fileSize, contentType } = await getUploadedFileRangeInfo(
      String(req.params.sourceId ?? ''),
      token,
    );

    const parsedRange = parseHttpRange(req.headers.range, fileSize);
    if (parsedRange === 'invalid') {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (!parsedRange) {
      res.setHeader('Content-Length', String(fileSize));
      res.status(200);
      pipeFileStream(absPath, req, res);
      return;
    }

    const { start, end } = parsedRange;
    const chunkSize = end - start + 1;

    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(chunkSize));
    pipeFileStream(absPath, req, res, { start, end });
  } catch (err) {
    next(err);
  }
}

export async function streamHlsAssetHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    if (!token) throw new UnauthorizedError('Missing stream token');

    const { assetPath, isPlaylist } = await resolveHlsAsset(
      String(req.params.sourceId ?? ''),
      String(req.params.segment ?? ''),
      token,
    );

    if (isPlaylist) {
      const raw = await fs.readFile(assetPath, 'utf8');
      const rewritten = raw.replace(
        /^(seg_\d+\.ts)$/gm,
        `$1?token=${encodeURIComponent(token)}`,
      );
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Cache-Control', 'private, no-cache');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(rewritten);
      return;
    }

    res.setHeader('Content-Type', 'video/mp2t');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200);
    pipeFileStream(assetPath, req, res);
  } catch (err) {
    next(err);
  }
}

export async function verifyHostTokenHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const hostId = String(req.headers['x-host-id'] ?? '');
    const hostSecret = String(req.headers['x-host-secret'] ?? '');
    const { token, sourceId } = req.body as { token?: string; sourceId?: string };

    if (!hostId || !hostSecret || !token || !sourceId) {
      throw new UnauthorizedError('Missing host verification headers or payload');
    }

    const data = await verifyHostStreamAccess({ hostId, hostSecret, token, sourceId });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function streamRemoteRelayHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    if (!token) throw new UnauthorizedError('Missing stream token');

    const payload = await getRemoteRelayPayload(
      String(req.params.sourceId ?? ''),
      token,
      req.headers.range,
    );

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.setHeader('Content-Type', payload.contentType);

    if (payload.kind === 'host_chunk') {
      res.status(206);
      res.setHeader('Content-Range', `bytes ${payload.start}-${payload.end}/${payload.totalSize}`);
      res.setHeader('Content-Length', String(payload.buffer.length));
      res.send(payload.buffer);
      return;
    }

    const parsedRange = parseHttpRange(req.headers.range, payload.fileSize);
    if (parsedRange === 'invalid') {
      res.status(416).setHeader('Content-Range', `bytes */${payload.fileSize}`).end();
      return;
    }

    if (!parsedRange) {
      res.setHeader('Content-Length', String(payload.fileSize));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200);
      pipeFileStream(payload.absPath, req, res);
      return;
    }

    const { start, end } = parsedRange;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${payload.fileSize}`);
    res.setHeader('Content-Length', String(end - start + 1));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    pipeFileStream(payload.absPath, req, res, { start, end });
  } catch (err) {
    next(err);
  }
}
