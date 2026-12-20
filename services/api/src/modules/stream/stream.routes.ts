import { Router, type Router as ExpressRouter } from 'express';
import { authenticate } from '../../middleware/auth.js';
import {
  getStreamAccessHandler,
  streamFileRangeHandler,
  streamHlsAssetHandler,
  streamRemoteRelayHandler,
  verifyHostTokenHandler,
} from './stream.controller.js';

export const streamRouter: ExpressRouter = Router();

streamRouter.get('/:mediaId/access', authenticate, getStreamAccessHandler);
streamRouter.get('/file/:sourceId', streamFileRangeHandler);
streamRouter.get('/hls/:sourceId/:segment', streamHlsAssetHandler);
streamRouter.get('/relay/:sourceId', streamRemoteRelayHandler);
streamRouter.post('/verify-host-token', verifyHostTokenHandler);
