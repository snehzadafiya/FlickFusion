import fs from 'node:fs/promises';
import path from 'node:path';
import { Queue } from 'bullmq';
import {
  generateVideoThumbnail,
  isDirectlyStreamable,
  probeMediaFile,
  transcodeVideoToHls,
} from '@flickfusion/config/ffmpeg';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { prisma } from './prisma.js';
import { getRedisHealth } from './redis.js';
import { notifyUser } from '../modules/notifications/notifications.service.js';

export interface MediaProcessingJobData {
  mediaId: string;
  sourceId: string;
  inputPath: string;
}

export const MEDIA_QUEUE_NAME = 'flickfusion-media-jobs';

let mediaQueue: Queue<MediaProcessingJobData> | null = null;

function getBullConnection() {
  if (!env.isRedisConfigured || env.isTest) {
    return null;
  }
  const url = new URL(env.REDIS_URL);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    maxRetriesPerRequest: null,
  };
}

export function getMediaQueue(): Queue<MediaProcessingJobData> | null {
  const conn = getBullConnection();
  if (!conn) return null;
  if (!mediaQueue) {
    mediaQueue = new Queue<MediaProcessingJobData>(MEDIA_QUEUE_NAME, {
      connection: conn,
    });
  }
  return mediaQueue;
}

export async function processMediaFileInline(job: MediaProcessingJobData): Promise<void> {
  const { mediaId, sourceId, inputPath } = job;
  try {
    await prisma.mediaSource.update({
      where: { id: sourceId },
      data: { transcodeStatus: 'PROCESSING' },
    });

    const stat = await fs.stat(inputPath).catch(() => null);
    let probed: Awaited<ReturnType<typeof probeMediaFile>> | null = null;
    try {
      probed = await probeMediaFile(inputPath, env.FFPROBE_PATH);
    } catch (err) {
      logger.warn(
        { mediaId, err: err instanceof Error ? err.message : String(err) },
        'ffprobe failed during media processing; keeping file stats',
      );
    }

    const durationSec = probed?.durationSec ?? 0;
    const thumbFileName = `${mediaId}.jpg`;
    const thumbAbsPath = path.resolve(env.thumbnailStorageAbsPath, thumbFileName);
    let thumbnailUrl: string | undefined;
    try {
      await generateVideoThumbnail(inputPath, thumbAbsPath, durationSec, env.FFMPEG_PATH);
      thumbnailUrl = `/api/media/${mediaId}/thumbnail`;
    } catch (err) {
      logger.warn(
        { mediaId, err: err instanceof Error ? err.message : String(err) },
        'ffmpeg thumbnail generation failed',
      );
    }

    const directPlayable = isDirectlyStreamable(
      probed?.containerFormat ?? path.extname(inputPath),
      probed?.videoCodec ?? null,
      probed?.audioCodec ?? null,
    );

    let hlsManifestPath: string | null = null;
    if (!directPlayable) {
      try {
        const hlsDir = path.resolve(env.hlsStorageAbsPath, sourceId);
        await transcodeVideoToHls(inputPath, hlsDir, env.FFMPEG_PATH);
        hlsManifestPath = path.join(sourceId, 'master.m3u8');
      } catch (err) {
        logger.error(
          { mediaId, err: err instanceof Error ? err.message : String(err) },
          'ffmpeg HLS transcode failed',
        );
      }
    }

    const readyMedia = await prisma.media.update({
      where: { id: mediaId },
      select: { id: true, ownerId: true, title: true },
      data: {
        ...(durationSec > 0 ? { durationSec } : {}),
        ...(thumbnailUrl ? { thumbnailUrl } : {}),
        ...(probed
          ? {
              metadata: {
                upsert: {
                  update: { ffprobeRawJson: probed.rawJson as object },
                  create: { ffprobeRawJson: probed.rawJson as object },
                },
              },
            }
          : {}),
      },
    });

    await prisma.mediaSource.update({
      where: { id: sourceId },
      data: {
        containerFormat: probed?.containerFormat ?? path.extname(inputPath).replace('.', ''),
        videoCodec: probed?.videoCodec ?? null,
        audioCodec: probed?.audioCodec ?? null,
        width: probed?.width ?? null,
        height: probed?.height ?? null,
        bitrateKbps: probed?.bitrateKbps ?? null,
        fileSizeBytes: probed?.fileSizeBytes
          ? BigInt(probed.fileSizeBytes)
          : stat
            ? BigInt(stat.size)
            : null,
        hlsManifestPath,
        transcodeStatus: directPlayable || hlsManifestPath ? 'READY' : 'FAILED',
      },
    });

    if (directPlayable || hlsManifestPath) {
      void notifyUser({
        userId: readyMedia.ownerId,
        type: 'MEDIA_READY',
        title: 'Media Processing Complete',
        body: `"${readyMedia.title}" is ready to stream and watch in a party.`,
        payload: { mediaId: readyMedia.id },
      });
    }
  } catch (err) {
    logger.error(
      { mediaId, err: err instanceof Error ? err.message : String(err) },
      'Inline media processing failed',
    );
    await prisma.mediaSource
      .update({
        where: { id: sourceId },
        data: { transcodeStatus: 'FAILED' },
      })
      .catch(() => undefined);
  }
}

export async function enqueueMediaProcessingJob(job: MediaProcessingJobData): Promise<void> {
  if (env.MEDIA_PROCESS_INLINE) {
    void processMediaFileInline(job);
    return;
  }

  const redisHealth = await getRedisHealth();
  const queue = getMediaQueue();
  if (redisHealth === 'connected' && queue) {
    try {
      await queue.add('process-media', job, {
        removeOnComplete: 50,
        removeOnFail: 50,
      });
      return;
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'Failed to enqueue to Redis; falling back to inline media processing',
      );
    }
  }

  // Graceful non-blocking inline fallback when Redis/worker is offline
  void processMediaFileInline(job);
}

export async function closeMediaQueue(): Promise<void> {
  if (mediaQueue) {
    await mediaQueue.close().catch(() => undefined);
    mediaQueue = null;
  }
}
