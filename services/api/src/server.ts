import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { closeMediaQueue } from './lib/mediaQueue.js';
import { prisma } from './lib/prisma.js';
import { closeRedisSafely, initRedisSafely } from './lib/redis.js';
import { sweepDueScheduledRoomReminders } from './modules/rooms/rooms.service.js';
import { setSocketServer } from './realtime/hub.js';
import { attachSocketServer } from './realtime/socketServer.js';

async function bootstrap() {
  await initRedisSafely();

  const app = createApp();
  const server = http.createServer(app);
  // Allow large local-Wi-Fi video uploads (up to 2 GB) without hitting Node's 5-minute default
  server.requestTimeout = 30 * 60 * 1000;
  const io = attachSocketServer(server);

  server.listen(env.API_PORT, env.API_HOST, () => {
    logger.info(
      {
        host: env.API_HOST,
        port: env.API_PORT,
        docs: `http://localhost:${env.API_PORT}/api-docs`,
      },
      'FlickFusion API listening',
    );
  });

  const reminderTimer = setInterval(() => {
    void sweepDueScheduledRoomReminders().catch(() => undefined);
  }, 60_000);

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down FlickFusion API');
    clearInterval(reminderTimer);
    void io.close();
    setSocketServer(null);
    server.close(async () => {
      await closeMediaQueue();
      await closeRedisSafely();
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error({ err }, 'Fatal error during FlickFusion API bootstrap');
  process.exit(1);
});
