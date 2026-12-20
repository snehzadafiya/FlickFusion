import fs from 'node:fs/promises';
import type { NextFunction, Request, Response } from 'express';
import type { MediaFilterQuery } from '@flickfusion/validation';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../../lib/errors.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import {
  addMediaToCollection,
  addMediaToPlaylist,
  createCollection,
  createHostPairingCode,
  createPlaylist,
  createUploadedMedia,
  deleteCollection,
  deleteMediaItem,
  deletePlaylist,
  disconnectHostClient,
  getHomeFeed,
  getMediaById,
  heartbeatMediaHost,
  indexMediaFromHost,
  listCollections,
  listHostConnections,
  listPlaylists,
  listUserMedia,
  listUserMediaHosts,
  listWatchHistory,
  pairWithMediaHost,
  registerMediaHost,
  removeItemFromPlaylist,
  removeMediaFromCollection,
  resolveSafeThumbnailPath,
  toggleMediaFavourite,
  updateMediaDetails,
  upsertWatchProgress,
} from './media.service.js';

export async function homeFeedHandler(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await getHomeFeed(req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listMediaHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const filters = (req as Request & { validatedQuery?: MediaFilterQuery }).validatedQuery!;
    const data = await listUserMedia(req.auth.userId, filters);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getMediaHandler(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const media = await getMediaById(String(req.params.id ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data: { media } });
  } catch (err) {
    next(err);
  }
}

export async function uploadMediaHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    if (!req.file) throw new BadRequestError('Video file is required', 'MISSING_FILE');

    const genresRaw = typeof req.body.genres === 'string' ? req.body.genres : '';
    const genres = genresRaw
      ? genresRaw
          .split(',')
          .map((g: string) => g.trim())
          .filter(Boolean)
      : undefined;

    const media = await createUploadedMedia({
      userId: req.auth.userId,
      file: req.file,
      title: typeof req.body.title === 'string' ? req.body.title : undefined,
      description: typeof req.body.description === 'string' ? req.body.description : undefined,
      genres,
    });
    res.status(201).json({ success: true, data: { media } });
  } catch (err) {
    next(err);
  }
}

export async function updateMediaHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const media = await updateMediaDetails(String(req.params.id ?? ''), req.auth.userId, req.body);
    res.status(200).json({ success: true, data: { media } });
  } catch (err) {
    next(err);
  }
}

export async function deleteMediaHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await deleteMediaItem(String(req.params.id ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function toggleFavouriteHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await toggleMediaFavourite(String(req.params.id ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateProgressHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const history = await upsertWatchProgress(
      String(req.params.id ?? ''),
      req.auth.userId,
      req.body,
    );
    res.status(200).json({ success: true, data: { history } });
  } catch (err) {
    next(err);
  }
}

export async function historyListHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const items = await listWatchHistory(req.auth.userId);
    res.status(200).json({ success: true, data: { items } });
  } catch (err) {
    next(err);
  }
}

export async function serveThumbnailHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const filePath = resolveSafeThumbnailPath(String(req.params.id ?? ''));
    try {
      await fs.access(filePath);
    } catch {
      throw new NotFoundError('Thumbnail not generated yet');
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(filePath);
  } catch (err) {
    next(err);
  }
}

export async function listCollectionsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const collections = await listCollections(req.auth.userId);
    res.status(200).json({ success: true, data: { collections } });
  } catch (err) {
    next(err);
  }
}

export async function createCollectionHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const collection = await createCollection(
      req.auth.userId,
      req.body.name,
      req.body.description,
    );
    res.status(201).json({ success: true, data: { collection } });
  } catch (err) {
    next(err);
  }
}

export async function addCollectionItemHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await addMediaToCollection(
      String(req.params.id ?? ''),
      req.body.mediaId,
      req.auth.userId,
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function removeCollectionItemHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await removeMediaFromCollection(
      String(req.params.id ?? ''),
      String(req.params.mediaId ?? ''),
      req.auth.userId,
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function deleteCollectionHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await deleteCollection(String(req.params.id ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listPlaylistsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const playlists = await listPlaylists(req.auth.userId);
    res.status(200).json({ success: true, data: { playlists } });
  } catch (err) {
    next(err);
  }
}

export async function createPlaylistHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const playlist = await createPlaylist(
      req.auth.userId,
      req.body.name,
      req.body.description,
      req.body.isPublic,
    );
    res.status(201).json({ success: true, data: { playlist } });
  } catch (err) {
    next(err);
  }
}

export async function addPlaylistItemHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await addMediaToPlaylist(
      String(req.params.id ?? ''),
      req.body.mediaId,
      req.auth.userId,
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function removePlaylistItemHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await removeItemFromPlaylist(
      String(req.params.id ?? ''),
      String(req.params.itemId ?? ''),
      req.auth.userId,
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function deletePlaylistHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await deletePlaylist(String(req.params.id ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listHostsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const hosts = await listUserMediaHosts(req.auth.userId);
    res.status(200).json({ success: true, data: { hosts } });
  } catch (err) {
    next(err);
  }
}

export async function registerHostHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await registerMediaHost(req.auth.userId, req.body);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function heartbeatHostHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const host = await heartbeatMediaHost(
      String(req.params.hostId ?? ''),
      req.auth.userId,
      req.body,
    );
    res.status(200).json({ success: true, data: { host } });
  } catch (err) {
    next(err);
  }
}

export async function indexHostMediaHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await indexMediaFromHost(
      String(req.params.hostId ?? ''),
      req.auth.userId,
      req.body,
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function generatePairingCodeHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await createHostPairingCode(String(req.params.hostId ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function pairHostHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await pairWithMediaHost(req.auth.userId, req.body, req.ip ?? null);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listHostConnectionsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const connections = await listHostConnections(
      String(req.params.hostId ?? ''),
      req.auth.userId,
    );
    res.status(200).json({ success: true, data: { connections } });
  } catch (err) {
    next(err);
  }
}

export async function disconnectHostClientHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await disconnectHostClient(
      String(req.params.hostId ?? ''),
      String(req.params.connectionId ?? ''),
      req.auth.userId,
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
