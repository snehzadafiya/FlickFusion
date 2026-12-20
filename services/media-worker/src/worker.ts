import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pino from 'pino';
import { PrismaClient } from '@prisma/client';
import { Worker, type Job } from 'bullmq';
import {
  generateVideoThumbnail,
  isDirectlyStreamable,
  probeMediaFile,
  transcodeVideoToHls,
} from '@flickfusion/config/ffmpeg';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export interface MediaProcessingJobData {
  mediaId: string;
  sourceId: string;
  inputPath: string;
}

export const MEDIA_QUEUE_NAME = 'flickfusion-media-jobs';

const logger = pino({ level: process.env.NODE_ENV === 'test' ? 'silent' : 'info' });
const prisma = new PrismaClient();

const workerDir = path.dirname(fileURLToPath(import.meta.url));
const apiStorageRoot = path.resolve(workerDir, '../../api/storage');

const thumbnailDir = process.env.THUMBNAIL_STORAGE_PATH?.trim()
  ? path.resolve(process.cwd(), process.env.THUMBNAIL_STORAGE_PATH)
  : path.join(apiStorageRoot, 'thumbnails');
const hlsDirRoot = process.env.HLS_STORAGE_PATH?.trim()
  ? path.resolve(process.cwd(), process.env.HLS_STORAGE_PATH)
  : path.join(apiStorageRoot, 'hls');
const ffmpegBin = process.env.FFMPEG_PATH || 'ffmpeg';
const ffprobeBin = process.env.FFPROBE_PATH || 'ffprobe';

export async function processMediaJob(data: MediaProcessingJobData): Promise<void> {
  const { mediaId, sourceId, inputPath } = data;
  logger.info({ mediaId, sourceId }, 'Starting background media processing');

  await prisma.mediaSource.update({
    where: { id: sourceId },
    data: { transcodeStatus: 'PROCESSING' },
  });

  const stat = await fs.stat(inputPath).catch(() => null);
  let probed: Awaited<ReturnType<typeof probeMediaFile>> | null = null;

  try {
    probed = await probeMediaFile(inputPath, ffprobeBin);
  } catch (err) {
    logger.warn({ mediaId, err: err instanceof Error ? err.message : String(err) }, 'ffprobe failed');
  }

  const durationSec = probed?.durationSec ?? 0;
  let thumbnailUrl: string | undefined;
  try {
    const thumbAbs = path.resolve(thumbnailDir, `${mediaId}.jpg`);
    await generateVideoThumbnail(inputPath, thumbAbs, durationSec, ffmpegBin);
    thumbnailUrl = `/api/media/${mediaId}/thumbnail`;
  } catch (err) {
    logger.warn(
      { mediaId, err: err instanceof Error ? err.message : String(err) },
      'thumbnail generation failed',
    );
  }

  const directPlayable = isDirectlyStreamable(
    probed?.containerFormat ?? path.extname(inputPath),
    probed?.videoCodec ?? null,
    probed?.audioCodec ?? null,
  );

  let hlsManifestPath: string | null = null;
  if (!directPlayable) {
    const outDir = path.resolve(hlsDirRoot, sourceId);
    await transcodeVideoToHls(inputPath, outDir, ffmpegBin);
    hlsManifestPath = path.join(sourceId, 'master.m3u8');
  }

  const updatedMedia = await prisma.media.update({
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
    await prisma.notification
      .create({
        data: {
          userId: updatedMedia.ownerId,
          type: 'MEDIA_READY',
          title: 'Media Processing Complete',
          body: `"${updatedMedia.title}" finished FFmpeg processing and is ready to play.`,
          payload: { mediaId: updatedMedia.id },
        },
      })
      .catch(() => undefined);
  }

  logger.info(
    {
      mediaId,
      sourceId,
      durationSec,
      hasThumbnail: Boolean(thumbnailUrl),
      directPlayable,
      hlsManifestPath,
    },
    'Media job completed',
  );
}

function startWorker() {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) {
    logger.error('REDIS_URL is not configured. Configure Redis to run @flickfusion/media-worker.');
    process.exit(1);
  }

  const parsed = new URL(redisUrl);
  const worker = new Worker<MediaProcessingJobData>(
    MEDIA_QUEUE_NAME,
    async (job: Job<MediaProcessingJobData>) => {
      await processMediaJob(job.data);
    },
    {
      connection: {
        host: parsed.hostname,
        port: Number(parsed.port || 6379),
        ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
        maxRetriesPerRequest: null,
      },
      concurrency: 1,
    },
  );

  worker.on('failed', async (job, err) => {
    logger.error({ jobId: job?.id, err: err.message }, 'Media job failed');
    if (job?.data.sourceId) {
      await prisma.mediaSource
        .update({
          where: { id: job.data.sourceId },
          data: { transcodeStatus: 'FAILED' },
        })
        .catch(() => undefined);
    }
  });

  logger.info({ queue: MEDIA_QUEUE_NAME }, 'FlickFusion Media Worker listening');

  const shutdown = async () => {
    await worker.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

if (process.env.NODE_ENV !== 'test') {
  startWorker();
}
