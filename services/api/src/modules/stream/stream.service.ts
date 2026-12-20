import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { StreamAccessDto, StreamQualityOptionDto } from '@flickfusion/shared-types';
import { env } from '../../config/env.js';
import { sha256Hex, timingSafeEqualHex } from '../../lib/crypto.js';
import { toSubtitleDto } from '../../lib/dto.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../lib/errors.js';
import {
  signMediaStreamToken,
  verifyMediaStreamToken,
  type MediaStreamTokenPayload,
} from '../../lib/mediaToken.js';
import { prisma } from '../../lib/prisma.js';
import { isHostRelayConnected, requestHostRangeChunk } from '../../realtime/hostRelay.js';

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
};

export async function getStreamAccessForMedia(
  mediaId: string,
  userId: string,
  requestedSourceId?: string,
  options?: { allowAuthorizedViewer?: boolean; roomId?: string; mode?: 'auto' | 'lan' | 'relay' },
): Promise<StreamAccessDto> {
  const media = await prisma.media.findUnique({
    where: { id: mediaId },
    include: {
      sources: { include: { host: true } },
      subtitles: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] },
    },
  });

  if (!media) {
    throw new NotFoundError('Media item not found');
  }
  if (media.ownerId !== userId && media.isPrivate && !options?.allowAuthorizedViewer) {
    throw new ForbiddenError('You do not have permission to stream this private media');
  }

  const source = requestedSourceId
    ? media.sources.find((s) => s.id === requestedSourceId)
    : media.sources[0];

  if (!source) {
    throw new NotFoundError('No media source available for playback', 'NO_MEDIA_SOURCE');
  }

  if (source.sourceType === 'SAMPLE_DEMO') {
    throw new NotFoundError(
      'This is a seeded sample preview entry without a local video file. Upload a video or connect your Windows Media Host to stream real media.',
      'SAMPLE_MEDIA_NO_BINARY',
    );
  }

  const { token, expiresAt } = signMediaStreamToken({
    userId,
    mediaId: media.id,
    sourceId: source.id,
    ...(options?.roomId ? { roomId: options.roomId } : {}),
  });

  const subtitles = media.subtitles.map((sub) => {
    const dto = toSubtitleDto(sub);
    const sep = dto.fileUrl.includes('?') ? '&' : '?';
    return {
      ...dto,
      fileUrl: `${dto.fileUrl}${sep}token=${encodeURIComponent(token)}`,
    };
  });

  if (source.sourceType === 'LOCAL_HOST') {
    const host = source.host;
    if (!host || !host.localIp || !host.port) {
      throw new NotFoundError('Media host connection details unavailable', 'HOST_UNAVAILABLE');
    }
    const base = `http://${host.localIp}:${host.port}`;
    const rangeUrl = `${base}/stream/${encodeURIComponent(source.id)}?token=${encodeURIComponent(token)}`;
    const hlsUrl =
      source.transcodeStatus === 'READY' &&
      source.containerFormat &&
      !['mp4', 'webm', 'mov'].includes(source.containerFormat.toLowerCase())
        ? `${base}/hls/${encodeURIComponent(source.id)}/master.m3u8?token=${encodeURIComponent(token)}`
        : null;
    const remoteRelayAvailable = env.REMOTE_RELAY_ENABLED && isHostRelayConnected(host.id);
    const remoteRelayUrl = env.REMOTE_RELAY_ENABLED
      ? `/api/stream/relay/${encodeURIComponent(source.id)}?token=${encodeURIComponent(token)}`
      : null;

    const useRelay = options?.mode === 'relay' && Boolean(remoteRelayUrl);
    const primaryUrl = useRelay ? remoteRelayUrl! : (hlsUrl ?? rangeUrl);
    const primaryType: 'range' | 'hls' = useRelay ? 'range' : hlsUrl ? 'hls' : 'range';

    const qualityOptions: StreamQualityOptionDto[] = [
      {
        label: source.height ? `${source.height}p LAN Direct` : 'Direct Wi-Fi LAN',
        height: source.height ?? null,
        streamUrl: rangeUrl,
        streamType: 'range',
      },
      ...(hlsUrl
        ? [
            {
              label: 'Adaptive HLS (LAN)',
              height: source.height ?? null,
              streamUrl: hlsUrl,
              streamType: 'hls' as const,
            },
          ]
        : []),
      ...(remoteRelayUrl
        ? [
            {
              label: remoteRelayAvailable ? 'Remote Relay (Online)' : 'Remote Relay (Host Offline)',
              height: source.height ?? null,
              streamUrl: remoteRelayUrl,
              streamType: 'range' as const,
            },
          ]
        : []),
    ];

    return {
      mediaId: media.id,
      sourceId: source.id,
      sourceType: source.sourceType,
      streamType: primaryType,
      streamUrl: primaryUrl,
      hlsMasterUrl: hlsUrl,
      fallbackRangeUrl: rangeUrl,
      remoteRelayUrl,
      remoteRelayAvailable,
      qualityOptions,
      thumbnailUrl: media.thumbnailUrl
        ? media.thumbnailUrl.startsWith('http://') || media.thumbnailUrl.startsWith('https://')
          ? media.thumbnailUrl
          : `${base}${media.thumbnailUrl}`
        : null,
      subtitles,
      expiresAt,
      transcodeStatus: source.transcodeStatus,
      hostOnline: host.isOnline || remoteRelayAvailable,
    };
  }

  const rangeUrl = `/api/stream/file/${encodeURIComponent(source.id)}?token=${encodeURIComponent(token)}`;
  const hlsUrl = source.hlsManifestPath
    ? `/api/stream/hls/${encodeURIComponent(source.id)}/master.m3u8?token=${encodeURIComponent(token)}`
    : null;
  const remoteRelayUrl = `/api/stream/relay/${encodeURIComponent(source.id)}?token=${encodeURIComponent(token)}`;
  const qualityOptions: StreamQualityOptionDto[] = [
    ...(hlsUrl
      ? [
          {
            label: 'Adaptive HLS (Auto)',
            height: source.height ?? null,
            streamUrl: hlsUrl,
            streamType: 'hls' as const,
          },
        ]
      : []),
    {
      label: source.height ? `${source.height}p Original` : 'Original Quality',
      height: source.height ?? null,
      streamUrl: rangeUrl,
      streamType: 'range',
    },
  ];

  return {
    mediaId: media.id,
    sourceId: source.id,
    sourceType: source.sourceType,
    streamType: hlsUrl ? 'hls' : 'range',
    streamUrl: hlsUrl ?? rangeUrl,
    hlsMasterUrl: hlsUrl,
    fallbackRangeUrl: rangeUrl,
    remoteRelayUrl,
    remoteRelayAvailable: true,
    qualityOptions,
    thumbnailUrl: media.thumbnailUrl,
    subtitles,
    expiresAt,
    transcodeStatus: source.transcodeStatus,
    hostOnline: true,
  };
}

async function canAccessSourceWithClaims(
  source: { mediaId: string; media: { ownerId: string; isPrivate: boolean } },
  claims: MediaStreamTokenPayload,
): Promise<boolean> {
  if (source.media.ownerId === claims.sub || !source.media.isPrivate) {
    return true;
  }
  if (!claims.roomId) {
    return false;
  }
  const room = await prisma.watchRoom.findUnique({
    where: { id: claims.roomId },
    include: {
      participants: {
        where: { userId: claims.sub, leftAt: null },
      },
    },
  });
  if (!room || room.status === 'ENDED' || room.mediaId !== source.mediaId) {
    return false;
  }
  return room.hostId === claims.sub || room.participants.some((p) => p.userId === claims.sub);
}

export async function authorizeStreamTokenForSource(sourceId: string, token: string) {
  let claims;
  try {
    claims = verifyMediaStreamToken(token);
  } catch {
    throw new UnauthorizedError('Invalid or expired media stream token', 'INVALID_STREAM_TOKEN');
  }

  if (claims.sourceId !== sourceId) {
    throw new ForbiddenError('Stream token does not match requested media source');
  }

  const source = await prisma.mediaSource.findUnique({
    where: { id: sourceId },
    include: { media: true },
  });

  if (!source) {
    throw new NotFoundError('Media source not found');
  }

  if (!(await canAccessSourceWithClaims(source, claims))) {
    throw new ForbiddenError('Access denied to private media source');
  }

  return { source, claims };
}

export async function verifyHostStreamAccess(params: {
  hostId: string;
  hostSecret: string;
  token: string;
  sourceId: string;
}) {
  const host = await prisma.mediaHost.findUnique({ where: { id: params.hostId } });
  if (!host || !host.hostSecretHash) {
    throw new UnauthorizedError('Unknown media host');
  }
  const incomingHash = sha256Hex(params.hostSecret);
  if (!timingSafeEqualHex(incomingHash, host.hostSecretHash)) {
    throw new UnauthorizedError('Invalid media host credentials');
  }

  const claims = verifyMediaStreamToken(params.token);
  const source = await prisma.mediaSource.findUnique({
    where: { id: params.sourceId },
    include: { media: true },
  });
  if (!source || source.hostId !== host.id) {
    throw new NotFoundError('Media source not found on this host');
  }
  if (!(await canAccessSourceWithClaims(source, claims))) {
    throw new ForbiddenError('User does not own this host media');
  }

  return { valid: true, userId: claims.sub, relativeKey: source.filePathOrKey };
}

export function resolveUploadedSourceFilePath(filePathOrKey: string): string {
  const safeName = path.basename(filePathOrKey);
  if (!safeName || safeName !== filePathOrKey) {
    throw new BadRequestError('Invalid media storage key', 'INVALID_MEDIA_KEY');
  }
  const abs = path.resolve(env.mediaStorageAbsPath, safeName);
  if (!abs.startsWith(env.mediaStorageAbsPath + path.sep)) {
    throw new BadRequestError('Invalid media path', 'INVALID_PATH');
  }
  return abs;
}

export async function getUploadedFileRangeInfo(sourceId: string, token: string) {
  const { source } = await authorizeStreamTokenForSource(sourceId, token);
  if (source.sourceType !== 'UPLOADED') {
    throw new BadRequestError('Direct file streaming is only available for uploaded media');
  }
  const absPath = resolveUploadedSourceFilePath(source.filePathOrKey);
  const stat = await fs.stat(absPath).catch(() => null);
  if (!stat) {
    throw new NotFoundError('Media file not found on storage');
  }
  const ext = path.extname(absPath).toLowerCase();
  const contentType = source.mimeType || MIME_BY_EXT[ext] || 'application/octet-stream';
  return { absPath, fileSize: stat.size, contentType };
}

export { parseHttpRange } from '@flickfusion/config/ffmpeg';

export async function resolveHlsAsset(sourceId: string, assetName: string, token: string) {
  await authorizeStreamTokenForSource(sourceId, token);
  if (!/^[a-zA-Z0-9_-]+\.(m3u8|ts)$/.test(assetName)) {
    throw new BadRequestError('Invalid HLS segment filename', 'INVALID_HLS_ASSET');
  }

  const hlsDir = path.resolve(env.hlsStorageAbsPath, sourceId);
  const assetPath = path.resolve(hlsDir, assetName);
  if (!assetPath.startsWith(hlsDir + path.sep) || !fsSync.existsSync(assetPath)) {
    throw new NotFoundError('HLS asset not found');
  }

  return { assetPath, isPlaylist: assetName.endsWith('.m3u8') };
}

export async function getRemoteRelayPayload(
  sourceId: string,
  token: string,
  rangeHeader?: string,
) {
  const { source } = await authorizeStreamTokenForSource(sourceId, token);

  if (source.sourceType === 'UPLOADED') {
    const absPath = resolveUploadedSourceFilePath(source.filePathOrKey);
    const stat = await fs.stat(absPath).catch(() => null);
    if (!stat) {
      throw new NotFoundError('Media file not found on storage');
    }
    const ext = path.extname(absPath).toLowerCase();
    const contentType = source.mimeType || MIME_BY_EXT[ext] || 'application/octet-stream';
    return {
      kind: 'uploaded' as const,
      absPath,
      fileSize: stat.size,
      contentType,
    };
  }

  if (source.sourceType === 'LOCAL_HOST' && source.hostId) {
    if (!env.REMOTE_RELAY_ENABLED) {
      throw new ForbiddenError('Remote streaming relay is disabled on this server');
    }
    let start = 0;
    let end = 1024 * 1024 - 1;
    if (rangeHeader) {
      const m = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader.trim());
      if (m) {
        start = Number(m[1]);
        const reqEnd = m[2] ? Number(m[2]) : start + 1024 * 1024 - 1;
        end = Math.min(reqEnd, start + 1024 * 1024 - 1);
      }
    }
    const chunk = await requestHostRangeChunk(source.hostId, {
      sourceId: source.id,
      relativeKey: source.filePathOrKey,
      start,
      end,
    });
    return {
      kind: 'host_chunk' as const,
      ...chunk,
    };
  }

  throw new BadRequestError('Remote relay is not supported for this media source');
}
