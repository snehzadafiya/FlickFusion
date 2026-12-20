import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

let redisClient: Redis | null = null;
let redisReady = false;

export function getRedisClient(): Redis | null {
  if (!env.isRedisConfigured || env.isTest) {
    return null;
  }

  if (!redisClient) {
    redisClient = new Redis(env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy(times) {
        if (times > 3) {
          return null;
        }
        return Math.min(times * 250, 1500);
      },
    });

    redisClient.on('ready', () => {
      redisReady = true;
      logger.info('Redis connection ready');
    });

    redisClient.on('error', (err) => {
      redisReady = false;
      logger.warn({ err: err.message }, 'Redis unavailable; continuing in degraded cache mode');
    });

    redisClient.on('end', () => {
      redisReady = false;
    });
  }

  return redisClient;
}

export async function initRedisSafely(): Promise<void> {
  const client = getRedisClient();
  if (!client) {
    return;
  }
  try {
    await client.connect();
    await client.ping();
    redisReady = true;
  } catch (err) {
    redisReady = false;
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'Redis unreachable at startup; running without Redis cache',
    );
  }
}

export async function closeRedisSafely(): Promise<void> {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      redisClient.disconnect();
    } finally {
      redisClient = null;
      redisReady = false;
    }
  }
}

export async function getRedisHealth(): Promise<'connected' | 'degraded' | 'not_configured'> {
  if (!env.isRedisConfigured) {
    return 'not_configured';
  }
  const client = getRedisClient();
  if (!client || !redisReady) {
    return 'degraded';
  }
  try {
    const res = await client.ping();
    return res === 'PONG' ? 'connected' : 'degraded';
  } catch {
    return 'degraded';
  }
}

export async function setPresenceCache(userId: string, status: string): Promise<void> {
  const client = getRedisClient();
  if (!client || !redisReady) return;
  try {
    await client.set(`presence:user:${userId}`, status, 'EX', 300);
  } catch {
    // Non-fatal in degraded Redis mode
  }
}

export async function clearPresenceCache(userId: string): Promise<void> {
  const client = getRedisClient();
  if (!client || !redisReady) return;
  try {
    await client.del(`presence:user:${userId}`);
  } catch {
    // Non-fatal in degraded Redis mode
  }
}

export async function setRoomRuntimeCache(
  roomId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const client = getRedisClient();
  if (!client || !redisReady) return;
  try {
    await client.set(`room:state:${roomId}`, JSON.stringify(payload), 'EX', 60 * 60 * 24);
  } catch {
    // Non-fatal in degraded Redis mode
  }
}

export async function getRoomRuntimeCache<T>(roomId: string): Promise<T | null> {
  const client = getRedisClient();
  if (!client || !redisReady) return null;
  try {
    const raw = await client.get(`room:state:${roomId}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function clearRoomRuntimeCache(roomId: string): Promise<void> {
  const client = getRedisClient();
  if (!client || !redisReady) return;
  try {
    await client.del(`room:state:${roomId}`);
  } catch {
    // Non-fatal in degraded Redis mode
  }
}
