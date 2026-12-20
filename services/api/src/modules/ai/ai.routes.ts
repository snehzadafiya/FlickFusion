import { Router, type Router as ExpressRouter } from 'express';
import {
  aiAssistantQuerySchema,
  appealReportSchema,
  chatModerationSchema,
  generateSubtitlesSchema,
  reviewReportSchema,
  semanticSearchQuerySchema,
  translateSubtitlesSchema,
} from '@flickfusion/validation';
import { authenticate } from '../../middleware/auth.js';
import { aiExpensiveRateLimiter } from '../../middleware/rateLimit.js';
import { validateBody } from '../../middleware/validate.js';
import {
  aiAssistantHandler,
  generateSubtitlesHandler,
  getAiJobHandler,
  getAiStatusHandler,
  indexEmbeddingsHandler,
  listAiJobsHandler,
  listModerationQueueHandler,
  moderateChatHandler,
  reviewModerationReportHandler,
  semanticSearchHandler,
  translateSubtitlesHandler,
  appealReportHandler,
} from './ai.controller.js';

export const aiRouter: ExpressRouter = Router();

aiRouter.get('/status', authenticate, getAiStatusHandler);
aiRouter.get('/jobs', authenticate, listAiJobsHandler);
aiRouter.get('/jobs/:jobId', authenticate, getAiJobHandler);
aiRouter.post(
  '/subtitles/generate',
  authenticate,
  aiExpensiveRateLimiter,
  validateBody(generateSubtitlesSchema),
  generateSubtitlesHandler,
);
aiRouter.post(
  '/subtitles/translate',
  authenticate,
  aiExpensiveRateLimiter,
  validateBody(translateSubtitlesSchema),
  translateSubtitlesHandler,
);
aiRouter.post('/assistant', authenticate, validateBody(aiAssistantQuerySchema), aiAssistantHandler);
aiRouter.post('/search', authenticate, validateBody(semanticSearchQuerySchema), semanticSearchHandler);
aiRouter.post('/embeddings/:mediaId', authenticate, indexEmbeddingsHandler);
aiRouter.post('/moderate', authenticate, validateBody(chatModerationSchema), moderateChatHandler);
aiRouter.get('/moderation/queue', authenticate, listModerationQueueHandler);
aiRouter.post(
  '/reports/:reportId/appeal',
  authenticate,
  validateBody(appealReportSchema),
  appealReportHandler,
);
aiRouter.patch(
  '/reports/:reportId/review',
  authenticate,
  validateBody(reviewReportSchema),
  reviewModerationReportHandler,
);
