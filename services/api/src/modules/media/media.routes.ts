import { Router, type Router as ExpressRouter } from 'express';
import {
  collectionMediaSchema,
  createCollectionSchema,
  createPlaylistSchema,
  indexHostMediaBatchSchema,
  mediaFilterQuerySchema,
  mediaHostHeartbeatSchema,
  pairMediaHostSchema,
  playlistMediaSchema,
  registerMediaHostSchema,
  updateMediaSchema,
  updateWatchProgressSchema,
} from '@flickfusion/validation';
import { authenticate } from '../../middleware/auth.js';
import { mediaUpload } from '../../middleware/upload.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import {
  addCollectionItemHandler,
  addPlaylistItemHandler,
  createCollectionHandler,
  createPlaylistHandler,
  deleteCollectionHandler,
  deleteMediaHandler,
  deletePlaylistHandler,
  disconnectHostClientHandler,
  generatePairingCodeHandler,
  getMediaHandler,
  heartbeatHostHandler,
  historyListHandler,
  homeFeedHandler,
  indexHostMediaHandler,
  listCollectionsHandler,
  listHostConnectionsHandler,
  listHostsHandler,
  listMediaHandler,
  listPlaylistsHandler,
  pairHostHandler,
  registerHostHandler,
  removeCollectionItemHandler,
  removePlaylistItemHandler,
  serveThumbnailHandler,
  toggleFavouriteHandler,
  updateMediaHandler,
  updateProgressHandler,
  uploadMediaHandler,
} from './media.controller.js';

export const mediaRouter: ExpressRouter = Router();

// Fixed sub-paths first
mediaRouter.get('/home-feed', authenticate, homeFeedHandler);
mediaRouter.get('/history/list', authenticate, historyListHandler);

mediaRouter.get('/collections/list', authenticate, listCollectionsHandler);
mediaRouter.post('/collections', authenticate, validateBody(createCollectionSchema), createCollectionHandler);
mediaRouter.post(
  '/collections/:id/items',
  authenticate,
  validateBody(collectionMediaSchema),
  addCollectionItemHandler,
);
mediaRouter.delete('/collections/:id/items/:mediaId', authenticate, removeCollectionItemHandler);
mediaRouter.delete('/collections/:id', authenticate, deleteCollectionHandler);

mediaRouter.get('/playlists/list', authenticate, listPlaylistsHandler);
mediaRouter.post('/playlists', authenticate, validateBody(createPlaylistSchema), createPlaylistHandler);
mediaRouter.post(
  '/playlists/:id/items',
  authenticate,
  validateBody(playlistMediaSchema),
  addPlaylistItemHandler,
);
mediaRouter.delete('/playlists/:id/items/:itemId', authenticate, removePlaylistItemHandler);
mediaRouter.delete('/playlists/:id', authenticate, deletePlaylistHandler);

mediaRouter.get('/hosts', authenticate, listHostsHandler);
mediaRouter.post('/hosts/register', authenticate, validateBody(registerMediaHostSchema), registerHostHandler);
mediaRouter.post('/hosts/pair', authenticate, validateBody(pairMediaHostSchema), pairHostHandler);
mediaRouter.post(
  '/hosts/:hostId/heartbeat',
  authenticate,
  validateBody(mediaHostHeartbeatSchema),
  heartbeatHostHandler,
);
mediaRouter.post(
  '/hosts/:hostId/index',
  authenticate,
  validateBody(indexHostMediaBatchSchema),
  indexHostMediaHandler,
);
mediaRouter.post('/hosts/:hostId/pairing-code', authenticate, generatePairingCodeHandler);
mediaRouter.get('/hosts/:hostId/connections', authenticate, listHostConnectionsHandler);
mediaRouter.delete(
  '/hosts/:hostId/connections/:connectionId',
  authenticate,
  disconnectHostClientHandler,
);

// Media library CRUD & playback tracking
mediaRouter.get('/', authenticate, validateQuery(mediaFilterQuerySchema), listMediaHandler);
mediaRouter.post('/upload', authenticate, mediaUpload.single('video'), uploadMediaHandler);
mediaRouter.get('/:id/thumbnail', serveThumbnailHandler);
mediaRouter.get('/:id', authenticate, getMediaHandler);
mediaRouter.patch('/:id', authenticate, validateBody(updateMediaSchema), updateMediaHandler);
mediaRouter.delete('/:id', authenticate, deleteMediaHandler);
mediaRouter.post('/:id/favourite', authenticate, toggleFavouriteHandler);
mediaRouter.post(
  '/:id/progress',
  authenticate,
  validateBody(updateWatchProgressSchema),
  updateProgressHandler,
);
