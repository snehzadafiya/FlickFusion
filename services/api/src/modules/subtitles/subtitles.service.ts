import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { convertSrtToVtt } from '@flickfusion/config';
import type { UploadSubtitleMetaInput } from '@flickfusion/validation';
import { env } from '../../config/env.js';
import { toSubtitleDto } from '../../lib/dto.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../lib/errors.js';
import { verifyMediaStreamToken } from '../../lib/mediaToken.js';
import { canUserViewMedia } from '../../lib/mediaAccess.js';
import { prisma } from '../../lib/prisma.js';
import {
  deleteTranscriptChunksForSubtitle,
  indexSubtitleTranscriptChunks,
} from '../ai/transcriptChunks.repo.js';
import { notifyUser } from '../notifications/notifications.service.js';

export async function listSubtitlesForMedia(mediaId: string, userId: string) {
  const media = await prisma.media.findUnique({ where: { id: mediaId } });
  if (!media) throw new NotFoundError('Media item not found');
  if (!(await canUserViewMedia(userId, media))) {
    throw new ForbiddenError('Cannot access subtitles for private media');
  }

  const rows = await prisma.subtitle.findMany({
    where: { mediaId },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  });
  return rows.map(toSubtitleDto);
}

export async function uploadSubtitleFile(params: {
  mediaId: string;
  userId: string;
  file: Express.Multer.File;
  meta: UploadSubtitleMetaInput;
}) {
  const media = await prisma.media.findUnique({ where: { id: params.mediaId } });
  if (!media) throw new NotFoundError('Media item not found');
  if (media.ownerId !== params.userId) {
    throw new ForbiddenError('You can only add subtitles to your own media');
  }

  const ext = path.extname(params.file.originalname).toLowerCase();
  const format = ext === '.srt' ? 'SRT' : 'VTT';
  const rawText = params.file.buffer.toString('utf8');
  const vttText = convertSrtToVtt(rawText);

  await fs.mkdir(env.subtitleStorageAbsPath, { recursive: true });
  const fileKey = `${crypto.randomUUID()}.vtt`;
  const absPath = path.resolve(env.subtitleStorageAbsPath, fileKey);
  if (!absPath.startsWith(env.subtitleStorageAbsPath + path.sep)) {
    throw new BadRequestError('Invalid subtitle storage path', 'INVALID_PATH');
  }
  await fs.writeFile(absPath, vttText, 'utf8');

  if (params.meta.isDefault) {
    await prisma.subtitle.updateMany({
      where: { mediaId: params.mediaId },
      data: { isDefault: false },
    });
  }

  const created = await prisma.subtitle.create({
    data: {
      mediaId: params.mediaId,
      language: params.meta.language,
      label: params.meta.label,
      format,
      source: 'UPLOADED',
      fileUrl: `/api/subtitles/${fileKey}`,
      isDefault: Boolean(params.meta.isDefault),
    },
  });

  // Update fileUrl cleanly with persisted subtitle ID
  const updated = await prisma.subtitle.update({
    where: { id: created.id },
    data: { fileUrl: `/api/subtitles/${created.id}/file?v=${fileKey}` },
  });

  await indexSubtitleTranscriptChunks({
    mediaId: media.id,
    subtitleId: created.id,
    rawSubtitleText: vttText,
  }).catch(() => undefined);

  void notifyUser({
    userId: media.ownerId,
    type: 'SUBTITLE_READY',
    title: 'Subtitle Track Added',
    body: `${params.meta.label} (${params.meta.language}) subtitles added to "${media.title}".`,
    payload: { mediaId: media.id, subtitleId: created.id },
  });

  return toSubtitleDto(updated);
}

export async function getSubtitleFilePayload(
  subtitleId: string,
  auth: { userId?: string; streamToken?: string },
) {
  const sub = await prisma.subtitle.findUnique({
    where: { id: subtitleId },
    include: { media: true },
  });
  if (!sub) throw new NotFoundError('Subtitle not found');

  let authorized = false;
  if (auth.userId && (await canUserViewMedia(auth.userId, sub.media))) {
    authorized = true;
  } else if (auth.streamToken) {
    try {
      const claims = verifyMediaStreamToken(auth.streamToken);
      if (claims.mediaId === sub.mediaId) {
        authorized = true;
      }
    } catch {
      authorized = false;
    }
  } else if (!sub.media.isPrivate) {
    authorized = true;
  }

  if (!authorized) {
    throw new UnauthorizedError('Valid stream token or authorization required for private subtitles');
  }

  const urlObj = new URL(sub.fileUrl, 'http://localhost');
  const fileKey = urlObj.searchParams.get('v') ?? `${sub.id}.vtt`;
  if (!/^[a-f0-9-]+\.vtt$/i.test(fileKey)) {
    throw new BadRequestError('Invalid subtitle key', 'INVALID_SUBTITLE_KEY');
  }

  const absPath = path.resolve(env.subtitleStorageAbsPath, fileKey);
  if (!absPath.startsWith(env.subtitleStorageAbsPath + path.sep)) {
    throw new BadRequestError('Invalid subtitle path', 'INVALID_PATH');
  }

  const content = await fs.readFile(absPath, 'utf8');
  return { content, fileKey };
}

export async function deleteSubtitle(subtitleId: string, userId: string) {
  const sub = await prisma.subtitle.findUnique({
    where: { id: subtitleId },
    include: { media: true },
  });
  if (!sub) throw new NotFoundError('Subtitle not found');
  if (sub.media.ownerId !== userId) {
    throw new ForbiddenError('Cannot delete another user’s subtitle');
  }

  const urlObj = new URL(sub.fileUrl, 'http://localhost');
  const fileKey = urlObj.searchParams.get('v');
  if (fileKey && /^[a-f0-9-]+\.vtt$/i.test(fileKey)) {
    const absPath = path.resolve(env.subtitleStorageAbsPath, fileKey);
    if (absPath.startsWith(env.subtitleStorageAbsPath + path.sep)) {
      await fs.unlink(absPath).catch(() => undefined);
    }
  }

  await deleteTranscriptChunksForSubtitle(subtitleId);
  await prisma.subtitle.delete({ where: { id: subtitleId } });
  return { deleted: true };
}

export async function getEditableSubtitleContent(subtitleId: string, userId: string) {
  const sub = await prisma.subtitle.findUnique({
    where: { id: subtitleId },
    include: { media: true },
  });
  if (!sub) throw new NotFoundError('Subtitle not found');
  if (sub.media.ownerId !== userId && sub.media.isPrivate) {
    throw new ForbiddenError('Cannot read private subtitle');
  }
  const { content } = await getSubtitleFilePayload(subtitleId, { userId });
  return {
    subtitle: toSubtitleDto(sub),
    content,
  };
}

export async function updateSubtitleContent(
  subtitleId: string,
  userId: string,
  input: { content: string; label?: string },
) {
  const sub = await prisma.subtitle.findUnique({
    where: { id: subtitleId },
    include: { media: true },
  });
  if (!sub) throw new NotFoundError('Subtitle not found');
  if (sub.media.ownerId !== userId) {
    throw new ForbiddenError('Only the media owner can edit subtitles');
  }

  const vttText = convertSrtToVtt(input.content);
  const urlObj = new URL(sub.fileUrl, 'http://localhost');
  const existingKey = urlObj.searchParams.get('v');
  const fileKey =
    existingKey && /^[a-f0-9-]+\.vtt$/i.test(existingKey)
      ? existingKey
      : `${crypto.randomUUID()}.vtt`;

  await fs.mkdir(env.subtitleStorageAbsPath, { recursive: true });
  const absPath = path.resolve(env.subtitleStorageAbsPath, fileKey);
  if (!absPath.startsWith(env.subtitleStorageAbsPath + path.sep)) {
    throw new BadRequestError('Invalid subtitle storage path', 'INVALID_PATH');
  }
  await fs.writeFile(absPath, vttText, 'utf8');

  const updated = await prisma.subtitle.update({
    where: { id: subtitleId },
    data: {
      ...(input.label ? { label: input.label } : {}),
      fileUrl: `/api/subtitles/${subtitleId}/file?v=${fileKey}`,
    },
  });

  await indexSubtitleTranscriptChunks({
    mediaId: sub.mediaId,
    subtitleId: sub.id,
    rawSubtitleText: vttText,
  }).catch(() => undefined);

  return toSubtitleDto(updated);
}
