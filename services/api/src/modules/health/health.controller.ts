import type { Request, Response } from 'express';
import type { HealthStatusDto } from '@flickfusion/shared-types';
import { env } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { getRedisHealth } from '../../lib/redis.js';

export async function getHealth(_req: Request, res: Response) {
  let database: 'connected' | 'disconnected' = 'disconnected';
  try {
    await prisma.$queryRaw`SELECT 1`;
    database = 'connected';
  } catch {
    database = 'disconnected';
  }

  const redis = await getRedisHealth();
  const status: HealthStatusDto['status'] =
    database === 'connected' && redis !== 'degraded' ? 'ok' : 'degraded';

  const payload: HealthStatusDto = {
    status,
    service: '@flickfusion/api',
    version: '0.1.0',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    dependencies: {
      database,
      redis,
      googleOAuth: env.isGoogleOAuthConfigured ? 'configured' : 'not_configured',
      aiService: env.isAiConfigured ? 'configured' : 'not_configured',
    },
  };

  res.status(database === 'connected' ? 200 : 503).json({
    success: true,
    data: payload,
  });
}
