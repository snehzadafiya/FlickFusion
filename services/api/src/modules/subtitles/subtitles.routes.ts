import { Router, type Router as ExpressRouter } from 'express';
import { authenticate, optionalAuthenticate } from '../../middleware/auth.js';
import { subtitleUpload } from '../../middleware/upload.js';
import {
  deleteSubtitleHandler,
  getSubtitleContentHandler,
  listMediaSubtitlesHandler,
  serveSubtitleFileHandler,
  updateSubtitleContentHandler,
  uploadSubtitleHandler,
} from './subtitles.controller.js';

export const subtitlesRouter: ExpressRouter = Router();

subtitlesRouter.get('/media/:mediaId', authenticate, listMediaSubtitlesHandler);
subtitlesRouter.post(
  '/media/:mediaId',
  authenticate,
  subtitleUpload.single('subtitle'),
  uploadSubtitleHandler,
);
subtitlesRouter.get('/:subtitleId/file', optionalAuthenticate, serveSubtitleFileHandler);
subtitlesRouter.get('/:subtitleId/content', authenticate, getSubtitleContentHandler);
subtitlesRouter.patch('/:subtitleId', authenticate, updateSubtitleContentHandler);
subtitlesRouter.delete('/:subtitleId', authenticate, deleteSubtitleHandler);
