import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  IndexHostMediaBatchInput,
  MediaFilterQuery,
  MediaHostHeartbeatInput,
  PairMediaHostInput,
  RegisterMediaHostInput,
  UpdateMediaInput,
  UpdateWatchProgressInput,
} from '@flickfusion/validation';
import type { Prisma } from '@prisma/client';
import { env } from '../../config/env.js';
import { generateOpaqueSecret, sha256Hex } from '../../lib/crypto.js';
import {
  toCollectionDto,
  toMediaHostConnectionDto,
  toMediaHostDto,
  toMediaItemDto,
  toPlaylistDto,
  toWatchHistoryEntryDto,
} from '../../lib/dto.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../lib/errors.js';
import { enqueueMediaProcessingJob } from '../../lib/mediaQueue.js';
import { generatePairingCode, signMediaStreamToken } from '../../lib/mediaToken.js';
import { prisma } from '../../lib/prisma.js';
import { getFriendActivity } from '../friends/friends.service.js';
import { listRoomsForUser } from '../rooms/rooms.service.js';
import { getPersonalizedRecommendations } from '../recommendations/recommendations.service.js';

function mediaIncludeForUser(userId: string) {
  return {
    metadata: true,
    sources: { include: { host: true } },
    subtitles: true,
    favourites: { where: { userId } },
    watchHistory: { where: { userId } },
  } as const;
}

export async function getHomeFeed(userId: string) {
  const [historyRows, recentRows, sampleRows, friendActivity, allRooms, recRes] = await Promise.all([
    prisma.watchHistory.findMany({
      where: { userId, completed: false },
      include: { media: { include: mediaIncludeForUser(userId) } },
      orderBy: { lastWatched: 'desc' },
      take: 10,
    }),
    prisma.media.findMany({
      where: { ownerId: userId, isSampleDemo: false },
      include: mediaIncludeForUser(userId),
      orderBy: { createdAt: 'desc' },
      take: 12,
    }),
    prisma.media.findMany({
      where: { isSampleDemo: true, isPrivate: false },
      include: mediaIncludeForUser(userId),
      orderBy: { createdAt: 'desc' },
      take: 6,
    }),
    getFriendActivity(userId).catch(() => []),
    listRoomsForUser(userId).catch(() => []),
    getPersonalizedRecommendations(userId, 8).catch(() => ({ items: [] })),
  ]);

  return {
    continueWatching: historyRows.map(toWatchHistoryEntryDto),
    recentlyAdded: recentRows.map(toMediaItemDto),
    libraryPreview: recentRows.slice(0, 8).map(toMediaItemDto),
    sampleItems: sampleRows.map(toMediaItemDto),
    friendActivity,
    activeRooms: allRooms.filter((r) => r.status === 'ACTIVE'),
    upcomingRooms: allRooms.filter((r) => r.status === 'SCHEDULED'),
    recommended: recRes.items,
  };
}

export async function listUserMedia(userId: string, filters: MediaFilterQuery) {
  const where: Prisma.MediaWhereInput = {
    AND: [
      filters.includeSamples
        ? { OR: [{ ownerId: userId }, { isSampleDemo: true, isPrivate: false }] }
        : { ownerId: userId, isSampleDemo: false },
      filters.search
        ? {
            OR: [
              { title: { contains: filters.search, mode: 'insensitive' } },
              { description: { contains: filters.search, mode: 'insensitive' } },
            ],
          }
        : {},
      filters.mediaType ? { mediaType: filters.mediaType } : {},
      filters.genre ? { metadata: { genres: { has: filters.genre } } } : {},
      filters.minDurationSec !== undefined ? { durationSec: { gte: filters.minDurationSec } } : {},
      filters.maxDurationSec !== undefined ? { durationSec: { lte: filters.maxDurationSec } } : {},
      filters.dateFrom || filters.dateTo
        ? {
            createdAt: {
              ...(filters.dateFrom ? { gte: new Date(filters.dateFrom) } : {}),
              ...(filters.dateTo ? { lte: new Date(filters.dateTo) } : {}),
            },
          }
        : {},
      filters.favouriteOnly ? { favourites: { some: { userId } } } : {},
    ],
  };

  const skip = (filters.page - 1) * filters.pageSize;
  const [rows, total] = await Promise.all([
    prisma.media.findMany({
      where,
      include: mediaIncludeForUser(userId),
      orderBy: { createdAt: 'desc' },
      skip,
      take: filters.pageSize,
    }),
    prisma.media.count({ where }),
  ]);

  return {
    items: rows.map(toMediaItemDto),
    total,
    page: filters.page,
    pageSize: filters.pageSize,
  };
}

export async function getMediaById(mediaId: string, userId: string) {
  const media = await prisma.media.findUnique({
    where: { id: mediaId },
    include: mediaIncludeForUser(userId),
  });
  if (!media) {
    throw new NotFoundError('Media item not found');
  }
  if (media.ownerId !== userId && media.isPrivate) {
    throw new ForbiddenError('You do not have access to this private media item');
  }
  return toMediaItemDto(media);
}

export async function createUploadedMedia(params: {
  userId: string;
  file: Express.Multer.File;
  title?: string;
  description?: string;
  genres?: string[];
}) {
  const baseTitle =
    params.title?.trim() ||
    path.basename(params.file.originalname, path.extname(params.file.originalname)).slice(0, 180);

  const ext = path.extname(params.file.filename).replace('.', '').toLowerCase();

  const media = await prisma.media.create({
    data: {
      ownerId: params.userId,
      title: baseTitle || 'Untitled Video',
      description: params.description?.trim() || null,
      mediaType: 'CLIP',
      isPrivate: true,
      isSampleDemo: false,
      metadata: {
        create: {
          genres: params.genres ?? [],
        },
      },
      sources: {
        create: {
          sourceType: 'UPLOADED',
          filePathOrKey: params.file.filename,
          mimeType: params.file.mimetype,
          containerFormat: ext,
          fileSizeBytes: BigInt(params.file.size),
          transcodeStatus: 'PENDING',
        },
      },
    },
    include: mediaIncludeForUser(params.userId),
  });

  const source = media.sources[0];
  if (source) {
    await enqueueMediaProcessingJob({
      mediaId: media.id,
      sourceId: source.id,
      inputPath: params.file.path,
    });
  }

  return toMediaItemDto(media);
}

export async function updateMediaDetails(mediaId: string, userId: string, input: UpdateMediaInput) {
  const existing = await prisma.media.findUnique({ where: { id: mediaId } });
  if (!existing) throw new NotFoundError('Media item not found');
  if (existing.ownerId !== userId) {
    throw new ForbiddenError('You can only edit your own media items');
  }

  const hasMetadataFields =
    input.genres !== undefined || input.director !== undefined || input.language !== undefined;

  const updated = await prisma.media.update({
    where: { id: mediaId },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.mediaType !== undefined ? { mediaType: input.mediaType } : {}),
      ...(input.releaseYear !== undefined ? { releaseYear: input.releaseYear } : {}),
      ...(input.isPrivate !== undefined ? { isPrivate: input.isPrivate } : {}),
      ...(hasMetadataFields
        ? {
            metadata: {
              upsert: {
                update: {
                  ...(input.genres !== undefined ? { genres: input.genres } : {}),
                  ...(input.director !== undefined ? { director: input.director } : {}),
                  ...(input.language !== undefined ? { language: input.language } : {}),
                },
                create: {
                  genres: input.genres ?? [],
                  director: input.director ?? null,
                  language: input.language ?? null,
                },
              },
            },
          }
        : {}),
    },
    include: mediaIncludeForUser(userId),
  });

  return toMediaItemDto(updated);
}

export async function deleteMediaItem(mediaId: string, userId: string) {
  const existing = await prisma.media.findUnique({
    where: { id: mediaId },
    include: { sources: true },
  });
  if (!existing) throw new NotFoundError('Media item not found');
  if (existing.ownerId !== userId) {
    throw new ForbiddenError('You can only delete your own media items');
  }

  for (const src of existing.sources) {
    if (src.sourceType === 'UPLOADED') {
      const fileAbs = path.resolve(env.mediaStorageAbsPath, path.basename(src.filePathOrKey));
      if (fileAbs.startsWith(env.mediaStorageAbsPath + path.sep)) {
        await fs.unlink(fileAbs).catch(() => undefined);
      }
      if (src.hlsManifestPath) {
        const hlsDir = path.resolve(env.hlsStorageAbsPath, src.id);
        if (hlsDir.startsWith(env.hlsStorageAbsPath + path.sep)) {
          await fs.rm(hlsDir, { recursive: true, force: true }).catch(() => undefined);
        }
      }
    }
  }

  const thumbAbs = path.resolve(env.thumbnailStorageAbsPath, `${mediaId}.jpg`);
  if (thumbAbs.startsWith(env.thumbnailStorageAbsPath + path.sep)) {
    await fs.unlink(thumbAbs).catch(() => undefined);
  }

  await prisma.media.delete({ where: { id: mediaId } });
  return { deleted: true };
}

export async function toggleMediaFavourite(mediaId: string, userId: string) {
  await getMediaById(mediaId, userId);

  const existing = await prisma.favourite.findUnique({
    where: { userId_mediaId: { userId, mediaId } },
  });

  if (existing) {
    await prisma.favourite.delete({ where: { id: existing.id } });
    return { isFavourite: false };
  }

  await prisma.favourite.create({
    data: { userId, mediaId },
  });
  return { isFavourite: true };
}

export async function upsertWatchProgress(
  mediaId: string,
  userId: string,
  input: UpdateWatchProgressInput,
) {
  const media = await prisma.media.findUnique({ where: { id: mediaId } });
  if (!media) throw new NotFoundError('Media item not found');
  if (media.ownerId !== userId && media.isPrivate) {
    throw new ForbiddenError('Cannot record progress for private media');
  }

  const totalSec = input.durationSec ?? media.durationSec;
  const completed =
    input.completed ?? (totalSec > 0 ? input.positionSec >= Math.floor(totalSec * 0.92) : false);

  const row = await prisma.watchHistory.upsert({
    where: { userId_mediaId: { userId, mediaId } },
    update: {
      positionSec: input.positionSec,
      ...(totalSec > 0 ? { durationSec: totalSec } : {}),
      completed,
      lastWatched: new Date(),
    },
    create: {
      userId,
      mediaId,
      positionSec: input.positionSec,
      durationSec: totalSec,
      completed,
      lastWatched: new Date(),
    },
    include: {
      media: { include: mediaIncludeForUser(userId) },
    },
  });

  return toWatchHistoryEntryDto(row);
}

export async function listWatchHistory(userId: string) {
  const rows = await prisma.watchHistory.findMany({
    where: { userId },
    include: {
      media: { include: mediaIncludeForUser(userId) },
    },
    orderBy: { lastWatched: 'desc' },
    take: 50,
  });
  return rows.map(toWatchHistoryEntryDto);
}

export function resolveSafeThumbnailPath(mediaId: string): string {
  if (!/^[a-f0-9-]+$/i.test(mediaId)) {
    throw new BadRequestError('Invalid media ID', 'INVALID_MEDIA_ID');
  }
  const abs = path.resolve(env.thumbnailStorageAbsPath, `${mediaId}.jpg`);
  if (!abs.startsWith(env.thumbnailStorageAbsPath + path.sep)) {
    throw new BadRequestError('Invalid thumbnail path', 'INVALID_PATH');
  }
  return abs;
}

// ============================================================================
// COLLECTIONS & PLAYLISTS
// ============================================================================

export async function listCollections(userId: string) {
  const rows = await prisma.collection.findMany({
    where: { ownerId: userId },
    include: {
      items: {
        include: { media: { include: mediaIncludeForUser(userId) } },
        orderBy: { addedAt: 'desc' },
      },
    },
    orderBy: { updatedAt: 'desc' },
  });
  return rows.map(toCollectionDto);
}

export async function createCollection(userId: string, name: string, description?: string) {
  const existing = await prisma.collection.findUnique({
    where: { ownerId_name: { ownerId: userId, name } },
  });
  if (existing) {
    throw new ConflictError('A collection with this name already exists', 'COLLECTION_EXISTS');
  }

  const created = await prisma.collection.create({
    data: {
      ownerId: userId,
      name,
      description: description ?? null,
    },
    include: {
      items: { include: { media: { include: mediaIncludeForUser(userId) } } },
    },
  });
  return toCollectionDto(created);
}

export async function addMediaToCollection(collectionId: string, mediaId: string, userId: string) {
  const col = await prisma.collection.findUnique({ where: { id: collectionId } });
  if (!col) throw new NotFoundError('Collection not found');
  if (col.ownerId !== userId) throw new ForbiddenError('Cannot modify another user’s collection');
  await getMediaById(mediaId, userId);

  await prisma.collectionItem.upsert({
    where: { collectionId_mediaId: { collectionId, mediaId } },
    update: {},
    create: { collectionId, mediaId },
  });
  return { added: true };
}

export async function removeMediaFromCollection(
  collectionId: string,
  mediaId: string,
  userId: string,
) {
  const col = await prisma.collection.findUnique({ where: { id: collectionId } });
  if (!col) throw new NotFoundError('Collection not found');
  if (col.ownerId !== userId) throw new ForbiddenError('Cannot modify another user’s collection');

  await prisma.collectionItem.deleteMany({ where: { collectionId, mediaId } });
  return { removed: true };
}

export async function deleteCollection(collectionId: string, userId: string) {
  const col = await prisma.collection.findUnique({ where: { id: collectionId } });
  if (!col) throw new NotFoundError('Collection not found');
  if (col.ownerId !== userId) throw new ForbiddenError('Cannot delete another user’s collection');
  await prisma.collection.delete({ where: { id: collectionId } });
  return { deleted: true };
}

export async function listPlaylists(userId: string) {
  const rows = await prisma.playlist.findMany({
    where: { ownerId: userId },
    include: {
      items: {
        include: { media: { include: mediaIncludeForUser(userId) } },
        orderBy: { position: 'asc' },
      },
    },
    orderBy: { updatedAt: 'desc' },
  });
  return rows.map(toPlaylistDto);
}

export async function createPlaylist(
  userId: string,
  name: string,
  description?: string,
  isPublic = false,
) {
  const created = await prisma.playlist.create({
    data: {
      ownerId: userId,
      name,
      description: description ?? null,
      isPublic,
    },
    include: {
      items: { include: { media: { include: mediaIncludeForUser(userId) } } },
    },
  });
  return toPlaylistDto(created);
}

export async function addMediaToPlaylist(playlistId: string, mediaId: string, userId: string) {
  const pl = await prisma.playlist.findUnique({ where: { id: playlistId } });
  if (!pl) throw new NotFoundError('Playlist not found');
  if (pl.ownerId !== userId) throw new ForbiddenError('Cannot modify another user’s playlist');
  await getMediaById(mediaId, userId);

  const last = await prisma.playlistItem.findFirst({
    where: { playlistId },
    orderBy: { position: 'desc' },
    select: { position: true },
  });
  const nextPosition = (last?.position ?? 0) + 1;

  await prisma.playlistItem.create({
    data: {
      playlistId,
      mediaId,
      position: nextPosition,
    },
  });
  return { added: true };
}

export async function removeItemFromPlaylist(playlistId: string, itemId: string, userId: string) {
  const pl = await prisma.playlist.findUnique({ where: { id: playlistId } });
  if (!pl) throw new NotFoundError('Playlist not found');
  if (pl.ownerId !== userId) throw new ForbiddenError('Cannot modify another user’s playlist');
  await prisma.playlistItem.deleteMany({ where: { id: itemId, playlistId } });
  return { removed: true };
}

export async function deletePlaylist(playlistId: string, userId: string) {
  const pl = await prisma.playlist.findUnique({ where: { id: playlistId } });
  if (!pl) throw new NotFoundError('Playlist not found');
  if (pl.ownerId !== userId) throw new ForbiddenError('Cannot delete another user’s playlist');
  await prisma.playlist.delete({ where: { id: playlistId } });
  return { deleted: true };
}

// ============================================================================
// MEDIA HOSTS & DEVICE PAIRING
// ============================================================================

export async function listUserMediaHosts(userId: string) {
  const hosts = await prisma.mediaHost.findMany({
    where: { ownerId: userId },
    include: {
      _count: {
        select: {
          connections: { where: { revokedAt: null } },
        },
      },
    },
    orderBy: { updatedAt: 'desc' },
  });
  return hosts.map(toMediaHostDto);
}

export async function registerMediaHost(userId: string, input: RegisterMediaHostInput) {
  const hostSecret = generateOpaqueSecret(32);
  const hostSecretHash = sha256Hex(hostSecret);

  const existing = await prisma.mediaHost.findFirst({
    where: { ownerId: userId, hostName: input.hostName },
  });

  const host = existing
    ? await prisma.mediaHost.update({
        where: { id: existing.id },
        data: {
          localIp: input.localIp,
          port: input.port,
          sharedFolders: input.sharedFolders,
          hostSecretHash,
          isOnline: true,
          lastHeartbeat: new Date(),
        },
        include: {
          _count: { select: { connections: { where: { revokedAt: null } } } },
        },
      })
    : await prisma.mediaHost.create({
        data: {
          ownerId: userId,
          hostName: input.hostName,
          localIp: input.localIp,
          port: input.port,
          sharedFolders: input.sharedFolders,
          hostSecretHash,
          isOnline: true,
          lastHeartbeat: new Date(),
        },
        include: {
          _count: { select: { connections: { where: { revokedAt: null } } } },
        },
      });

  return {
    host: toMediaHostDto(host),
    hostSecret,
  };
}

export async function heartbeatMediaHost(
  hostId: string,
  userId: string,
  input: MediaHostHeartbeatInput,
) {
  const existing = await prisma.mediaHost.findUnique({ where: { id: hostId } });
  if (!existing) throw new NotFoundError('Media host not found');
  if (existing.ownerId !== userId) throw new ForbiddenError('Cannot update another user’s host');

  const updated = await prisma.mediaHost.update({
    where: { id: hostId },
    data: {
      ...(input.localIp !== undefined ? { localIp: input.localIp } : {}),
      ...(input.port !== undefined ? { port: input.port } : {}),
      ...(input.sharedFolders !== undefined ? { sharedFolders: input.sharedFolders } : {}),
      isOnline: input.isOnline,
      lastHeartbeat: new Date(),
    },
    include: {
      _count: { select: { connections: { where: { revokedAt: null } } } },
    },
  });

  return toMediaHostDto(updated);
}

export async function indexMediaFromHost(
  hostId: string,
  userId: string,
  input: IndexHostMediaBatchInput,
) {
  const host = await prisma.mediaHost.findUnique({ where: { id: hostId } });
  if (!host) throw new NotFoundError('Media host not found');
  if (host.ownerId !== userId) throw new ForbiddenError('Cannot index into another user’s host');

  let indexedCount = 0;
  for (const item of input.items) {
    const existingSource = await prisma.mediaSource.findFirst({
      where: { hostId, filePathOrKey: item.relativeKey },
      select: { id: true, mediaId: true },
    });

    if (existingSource) {
      await prisma.media.update({
        where: { id: existingSource.mediaId },
        data: {
          title: item.title,
          durationSec: item.durationSec,
          ...(item.thumbnailUrl ? { thumbnailUrl: item.thumbnailUrl } : {}),
          ...(item.genres
            ? {
                metadata: {
                  upsert: {
                    update: { genres: item.genres },
                    create: { genres: item.genres },
                  },
                },
              }
            : {}),
        },
      });
      await prisma.mediaSource.update({
        where: { id: existingSource.id },
        data: {
          mimeType: item.mimeType ?? null,
          containerFormat: item.containerFormat ?? null,
          videoCodec: item.videoCodec ?? null,
          audioCodec: item.audioCodec ?? null,
          width: item.width ?? null,
          height: item.height ?? null,
          bitrateKbps: item.bitrateKbps ?? null,
          fileSizeBytes: item.fileSizeBytes !== undefined ? BigInt(item.fileSizeBytes) : null,
          transcodeStatus: item.transcodeStatus,
        },
      });
    } else {
      await prisma.media.create({
        data: {
          ownerId: userId,
          title: item.title,
          mediaType: 'MOVIE',
          durationSec: item.durationSec,
          thumbnailUrl: item.thumbnailUrl ?? null,
          isPrivate: true,
          isSampleDemo: false,
          metadata: {
            create: {
              genres: item.genres ?? [],
            },
          },
          sources: {
            create: {
              hostId,
              sourceType: 'LOCAL_HOST',
              filePathOrKey: item.relativeKey,
              mimeType: item.mimeType ?? null,
              containerFormat: item.containerFormat ?? null,
              videoCodec: item.videoCodec ?? null,
              audioCodec: item.audioCodec ?? null,
              width: item.width ?? null,
              height: item.height ?? null,
              bitrateKbps: item.bitrateKbps ?? null,
              fileSizeBytes: item.fileSizeBytes !== undefined ? BigInt(item.fileSizeBytes) : null,
              transcodeStatus: item.transcodeStatus,
            },
          },
        },
      });
    }
    indexedCount++;
  }

  return { indexedCount };
}

export async function createHostPairingCode(hostId: string, userId: string) {
  const host = await prisma.mediaHost.findUnique({ where: { id: hostId } });
  if (!host) throw new NotFoundError('Media host not found');
  if (host.ownerId !== userId) {
    throw new ForbiddenError('Cannot generate pairing code for another user’s host');
  }

  const pairingCode = generatePairingCode();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

  await prisma.mediaHost.update({
    where: { id: hostId },
    data: {
      pairingCode,
      pairingExpires: expiresAt,
    },
  });

  const qrPayload = JSON.stringify({
    type: 'flickfusion_host_pair',
    hostId: host.id,
    hostName: host.hostName,
    localIp: host.localIp,
    port: host.port,
    pairingCode,
    expiresAt: expiresAt.toISOString(),
  });

  return {
    hostId: host.id,
    hostName: host.hostName,
    pairingCode,
    expiresAt: expiresAt.toISOString(),
    localIp: host.localIp,
    port: host.port,
    qrPayload,
  };
}

export async function pairWithMediaHost(
  userId: string,
  input: PairMediaHostInput,
  clientIp: string | null,
) {
  const host = await prisma.mediaHost.findFirst({
    where: {
      ownerId: userId,
      pairingCode: input.pairingCode.toUpperCase(),
    },
    include: {
      _count: { select: { connections: { where: { revokedAt: null } } } },
    },
  });

  if (!host || !host.pairingExpires || host.pairingExpires <= new Date()) {
    throw new UnauthorizedError('Invalid or expired media host pairing code', 'INVALID_PAIRING_CODE');
  }

  const connection = await prisma.mediaHostConnection.create({
    data: {
      hostId: host.id,
      userId,
      deviceName: input.deviceName,
      platform: input.platform ?? 'ANDROID',
      clientIp,
    },
  });

  const effectiveIp = input.hostIp ?? host.localIp ?? '127.0.0.1';
  const effectivePort = input.hostPort ?? host.port ?? 4747;
  const hostBaseUrl = `http://${effectiveIp}:${effectivePort}`;

  const { token: hostAccessToken } = signMediaStreamToken({
    userId,
    mediaId: host.id,
    sourceId: connection.id,
    ttlMinutes: 60 * 12,
  });

  return {
    host: toMediaHostDto(host),
    connection: toMediaHostConnectionDto(connection),
    hostBaseUrl,
    hostAccessToken,
  };
}

export async function listHostConnections(hostId: string, userId: string) {
  const host = await prisma.mediaHost.findUnique({ where: { id: hostId } });
  if (!host) throw new NotFoundError('Media host not found');
  if (host.ownerId !== userId) throw new ForbiddenError('Cannot view another user’s host devices');

  const rows = await prisma.mediaHostConnection.findMany({
    where: { hostId, revokedAt: null },
    orderBy: { pairedAt: 'desc' },
  });
  return rows.map(toMediaHostConnectionDto);
}

export async function disconnectHostClient(
  hostId: string,
  connectionId: string,
  userId: string,
) {
  const host = await prisma.mediaHost.findUnique({ where: { id: hostId } });
  if (!host) throw new NotFoundError('Media host not found');
  if (host.ownerId !== userId) {
    throw new ForbiddenError('Cannot disconnect devices from another user’s host');
  }

  const conn = await prisma.mediaHostConnection.findUnique({ where: { id: connectionId } });
  if (!conn || conn.hostId !== hostId) {
    throw new NotFoundError('Connected device not found');
  }

  await prisma.mediaHostConnection.update({
    where: { id: connectionId },
    data: { revokedAt: new Date() },
  });

  return { disconnected: true };
}
