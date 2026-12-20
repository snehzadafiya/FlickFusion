import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { openApiSpec } from './docs/openapi.js';
import { ForbiddenError } from './lib/errors.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { generalRateLimiter, streamRateLimiter } from './middleware/rateLimit.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { callsRouter } from './modules/calls/calls.routes.js';
import { conversationsRouter } from './modules/conversations/conversations.routes.js';
import { devicesRouter } from './modules/devices/devices.routes.js';
import { friendsRouter } from './modules/friends/friends.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { aiRouter } from './modules/ai/ai.routes.js';
import { mediaRouter } from './modules/media/media.routes.js';
import { messagesRouter } from './modules/messages/messages.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { recommendationsRouter } from './modules/recommendations/recommendations.routes.js';
import { roomsRouter } from './modules/rooms/rooms.routes.js';
import { settingsRouter } from './modules/settings/settings.routes.js';
import { streamRouter } from './modules/stream/stream.routes.js';
import { subtitlesRouter } from './modules/subtitles/subtitles.routes.js';
import { usersRouter } from './modules/users/users.routes.js';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.isProduction ? 1 : false);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.corsOrigins.includes(origin) || origin === env.WEB_APP_URL) {
          callback(null, true);
          return;
        }
        callback(new ForbiddenError(`Origin ${origin} not allowed by CORS`, 'CORS_ORIGIN_DENIED'));
      },
      credentials: true,
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());
  app.use(generalRateLimiter);

  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      logger.info(
        {
          method: req.method,
          // Log pathname only so signed ?token= media URLs are never written to logs
          path: req.path,
          statusCode: res.statusCode,
          durationMs: Date.now() - start,
        },
        'http_request',
      );
    });
    next();
  });

  app.get('/api-docs.json', (_req, res) => {
    res.json(openApiSpec);
  });
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/devices', devicesRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/media', mediaRouter);
  app.use('/api/subtitles', subtitlesRouter);
  app.use('/api/stream', streamRateLimiter, streamRouter);
  app.use('/api/friends', friendsRouter);
  app.use('/api/conversations', conversationsRouter);
  app.use('/api/messages', messagesRouter);
  app.use('/api/rooms', roomsRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/calls', callsRouter);
  app.use('/api/recommendations', recommendationsRouter);
  app.use('/api/ai', aiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
