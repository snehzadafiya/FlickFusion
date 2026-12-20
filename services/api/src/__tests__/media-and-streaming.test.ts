import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { convertSrtToVtt } from '@flickfusion/config';
import { parseHttpRange } from '@flickfusion/config/ffmpeg';

const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-phase2-api-'));
const mediaDir = path.join(tmpRoot, 'media');
const subtitleDir = path.join(tmpRoot, 'subtitles');
await fs.mkdir(mediaDir, { recursive: true });
await fs.mkdir(subtitleDir, { recursive: true });

const sampleVideoFileName = 'test-sample-video.mp4';
const sampleVideoBytes = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZflickfusion-stream-test');
await fs.writeFile(path.join(mediaDir, sampleVideoFileName), sampleVideoBytes);

process.env.MEDIA_STORAGE_PATH = mediaDir;
process.env.SUBTITLE_STORAGE_PATH = subtitleDir;

const { signMediaStreamToken } = await import('../lib/mediaToken.js');
const { toMediaItemDto } = await import('../lib/dto.js');

const ownerId = crypto.randomUUID();
const otherUserId = crypto.randomUUID();
const sessionOwnerId = crypto.randomUUID();
const sessionOtherId = crypto.randomUUID();
const mediaId = crypto.randomUUID();
const sourceId = crypto.randomUUID();
const hostId = crypto.randomUUID();
const hostConnId = crypto.randomUUID();

const subtitleRows: {
  id: string;
  mediaId: string;
  language: string;
  label: string;
  format: 'SRT' | 'VTT';
  source: 'UPLOADED';
  fileUrl: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}[] = [];

const watchHistoryRows: {
  id: string;
  userId: string;
  mediaId: string;
  positionSec: number;
  durationSec: number;
  completed: boolean;
  lastWatched: Date;
  createdAt: Date;
  updatedAt: Date;
}[] = [];

const favouriteRows: { id: string; userId: string; mediaId: string; createdAt: Date }[] = [];

const hostState = {
  id: hostId,
  ownerId,
  hostName: 'Windows-Laptop',
  hostSecretHash: null as string | null,
  pairingCode: 'FF-778899',
  pairingExpires: new Date(Date.now() + 600_000),
  localIp: '192.168.1.25',
  port: 4747,
  isOnline: true,
  lastHeartbeat: new Date(),
  sharedFolders: ['C:\\Videos'],
  createdAt: new Date(),
  updatedAt: new Date(),
};

const hostConnections: {
  id: string;
  hostId: string;
  userId: string;
  deviceName: string;
  platform: 'ANDROID';
  clientIp: string | null;
  pairedAt: Date;
  lastSeenAt: Date;
  revokedAt: Date | null;
}[] = [
  {
    id: hostConnId,
    hostId,
    userId: ownerId,
    deviceName: 'Pixel Phone',
    platform: 'ANDROID',
    clientIp: '192.168.1.40',
    pairedAt: new Date(),
    lastSeenAt: new Date(),
    revokedAt: null,
  },
];

const mediaRow = {
  id: mediaId,
  ownerId,
  title: 'Private Vacation Clip',
  description: '4K personal test clip',
  mediaType: 'CLIP' as const,
  thumbnailUrl: null,
  backdropUrl: null,
  durationSec: 120,
  releaseYear: 2026,
  isPrivate: true,
  isSampleDemo: false,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const sourceRow = {
  id: sourceId,
  mediaId,
  hostId: null,
  sourceType: 'UPLOADED' as const,
  filePathOrKey: sampleVideoFileName,
  hlsManifestPath: null,
  mimeType: 'video/mp4',
  containerFormat: 'mp4',
  videoCodec: 'h264',
  audioCodec: 'aac',
  width: 1280,
  height: 720,
  bitrateKbps: 1500,
  fileSizeBytes: BigInt(sampleVideoBytes.length),
  transcodeStatus: 'READY' as const,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockPrisma = {
  $queryRaw: vi.fn(async () => [{ '?column?': 1 }]),
  $disconnect: vi.fn(async () => undefined),
  session: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      if (where.id === sessionOwnerId) {
        return {
          id: sessionOwnerId,
          userId: ownerId,
          revokedAt: null,
          expiresAt: new Date(Date.now() + 3600_000),
          user: { isActive: true, deletedAt: null, role: 'USER' },
        };
      }
      if (where.id === sessionOtherId) {
        return {
          id: sessionOtherId,
          userId: otherUserId,
          revokedAt: null,
          expiresAt: new Date(Date.now() + 3600_000),
          user: { isActive: true, deletedAt: null, role: 'USER' },
        };
      }
      return null;
    }),
  },
  media: {
    findUnique: vi.fn(async ({ where, include }: { where: { id: string }; include?: Record<string, unknown> }) => {
      if (where.id !== mediaId) return null;
      return {
        ...mediaRow,
        ...(include?.metadata ? { metadata: null } : {}),
        ...(include?.sources ? { sources: [{ ...sourceRow, host: null }] } : {}),
        ...(include?.subtitles ? { subtitles: subtitleRows } : {}),
        ...(include?.favourites ? { favourites: favouriteRows } : {}),
        ...(include?.watchHistory ? { watchHistory: watchHistoryRows } : {}),
      };
    }),
    findMany: vi.fn(async ({ where }: { where: { ownerId?: string } }) => {
      if (where?.ownerId === otherUserId) return [];
      return [
        {
          ...mediaRow,
          metadata: null,
          sources: [sourceRow],
          subtitles: subtitleRows,
          favourites: favouriteRows,
          watchHistory: watchHistoryRows,
        },
      ];
    }),
    count: vi.fn(async () => 1),
  },
  mediaSource: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      if (where.id !== sourceId) return null;
      return { ...sourceRow, media: mediaRow };
    }),
  },
  subtitle: {
    findMany: vi.fn(async () => subtitleRows),
    create: vi.fn(async ({ data }: { data: Omit<(typeof subtitleRows)[0], 'id' | 'createdAt' | 'updatedAt'> }) => {
      const row = {
        id: crypto.randomUUID(),
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      subtitleRows.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: { fileUrl: string } }) => {
      const row = subtitleRows.find((s) => s.id === where.id)!;
      row.fileUrl = data.fileUrl;
      return row;
    }),
    updateMany: vi.fn(async () => ({ count: 0 })),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const row = subtitleRows.find((s) => s.id === where.id);
      return row ? { ...row, media: mediaRow } : null;
    }),
    delete: vi.fn(async ({ where }: { where: { id: string } }) => {
      const idx = subtitleRows.findIndex((s) => s.id === where.id);
      if (idx >= 0) subtitleRows.splice(idx, 1);
      return { id: where.id };
    }),
  },
  favourite: {
    findUnique: vi.fn(async () => favouriteRows[0] ?? null),
    create: vi.fn(async ({ data }: { data: { userId: string; mediaId: string } }) => {
      const row = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
      favouriteRows.push(row);
      return row;
    }),
    delete: vi.fn(async () => {
      favouriteRows.pop();
      return {};
    }),
  },
  watchHistory: {
    findMany: vi.fn(async () =>
      watchHistoryRows.map((h) => ({
        ...h,
        media: {
          ...mediaRow,
          metadata: null,
          sources: [sourceRow],
          subtitles: subtitleRows,
          favourites: favouriteRows,
          watchHistory: watchHistoryRows,
        },
      })),
    ),
    upsert: vi.fn(async ({ create, update }: { create: Record<string, unknown>; update: Record<string, unknown> }) => {
      let row = watchHistoryRows[0];
      if (row) {
        Object.assign(row, update);
      } else {
        row = {
          id: crypto.randomUUID(),
          userId: String(create.userId),
          mediaId: String(create.mediaId),
          positionSec: Number(create.positionSec),
          durationSec: Number(create.durationSec),
          completed: Boolean(create.completed),
          lastWatched: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        watchHistoryRows.push(row);
      }
      return {
        ...row,
        media: {
          ...mediaRow,
          metadata: null,
          sources: [sourceRow],
          subtitles: subtitleRows,
          favourites: favouriteRows,
          watchHistory: watchHistoryRows,
        },
      };
    }),
  },
  mediaHost: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      where.id === hostId ? hostState : null,
    ),
    findFirst: vi.fn(async ({ where }: { where: { ownerId: string; pairingCode?: string } }) =>
      where.ownerId === ownerId && where.pairingCode === hostState.pairingCode
        ? { ...hostState, _count: { connections: hostConnections.filter((c) => !c.revokedAt).length } }
        : null,
    ),
  },
  mediaHostConnection: {
    create: vi.fn(async ({ data }: { data: { hostId: string; userId: string; deviceName: string; platform: 'ANDROID'; clientIp: string | null } }) => {
      const row = {
        id: crypto.randomUUID(),
        ...data,
        pairedAt: new Date(),
        lastSeenAt: new Date(),
        revokedAt: null,
      };
      hostConnections.push(row);
      return row;
    }),
    findMany: vi.fn(async () => hostConnections.filter((c) => !c.revokedAt)),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      hostConnections.find((c) => c.id === where.id) ?? null,
    ),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: { revokedAt: Date } }) => {
      const row = hostConnections.find((c) => c.id === where.id)!;
      row.revokedAt = data.revokedAt;
      return row;
    }),
  },
};

vi.mock('../lib/prisma.js', () => ({
  prisma: mockPrisma,
}));

const { signAccessToken } = await import('../lib/crypto.js');
const { createApp } = await import('../app.js');

describe('FlickFusion Phase 2 Media, Streaming & Host Pairing', () => {
  const app = createApp();
  let ownerJwt = '';
  let otherJwt = '';

  beforeAll(() => {
    ownerJwt = signAccessToken({ userId: ownerId, sessionId: sessionOwnerId, role: 'USER' }).token;
    otherJwt = signAccessToken({ userId: otherUserId, sessionId: sessionOtherId, role: 'USER' }).token;
  });

  it('prevents unauthorized users from accessing private media or stream URLs', async () => {
    const mediaRes = await request(app)
      .get(`/api/media/${mediaId}`)
      .set('Authorization', `Bearer ${otherJwt}`);
    expect(mediaRes.status).toBe(403);

    const streamRes = await request(app)
      .get(`/api/stream/${mediaId}/access`)
      .set('Authorization', `Bearer ${otherJwt}`);
    expect(streamRes.status).toBe(403);

    // Tampered media token rejected
    const badStream = await request(app).get(`/api/stream/file/${sourceId}?token=invalid.jwt.token`);
    expect(badStream.status).toBe(401);
  });

  it('issues signed stream tokens and serves HTTP 206 Partial Content Range requests', async () => {
    const accessRes = await request(app)
      .get(`/api/stream/${mediaId}/access`)
      .set('Authorization', `Bearer ${ownerJwt}`);

    expect(accessRes.status).toBe(200);
    expect(accessRes.body.data.streamType).toBe('range');
    const streamUrl: string = accessRes.body.data.streamUrl;

    // HTTP Range request for bytes 10..19
    const rangeRes = await request(app).get(streamUrl).set('Range', 'bytes=10-19');
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers['accept-ranges']).toBe('bytes');
    expect(rangeRes.headers['content-range']).toBe(`bytes 10-19/${sampleVideoBytes.length}`);
    expect(Buffer.from(rangeRes.body).toString('utf8')).toBe(
      sampleVideoBytes.subarray(10, 20).toString('utf8'),
    );

    // Invalid range returns 416
    const badRange = await request(app).get(streamUrl).set('Range', 'bytes=9999-10050');
    expect(badRange.status).toBe(416);
  });

  it('uploads SRT subtitles, converts to WebVTT, and serves them with stream token', async () => {
    const srtContent = `1\n00:00:01,000 --> 00:00:03,500\nWelcome to FlickFusion\n`;
    const uploadRes = await request(app)
      .post(`/api/subtitles/media/${mediaId}`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .field('language', 'en')
      .field('label', 'English')
      .attach('subtitle', Buffer.from(srtContent, 'utf8'), {
        filename: 'movie.srt',
        contentType: 'application/x-subrip',
      });

    expect(uploadRes.status).toBe(201);
    const subUrl: string = uploadRes.body.data.subtitle.fileUrl;
    const { token } = signMediaStreamToken({ userId: ownerId, mediaId, sourceId });

    const vttRes = await request(app).get(`${subUrl}&token=${encodeURIComponent(token)}`);
    expect(vttRes.status).toBe(200);
    expect(vttRes.text).toContain('WEBVTT');
    expect(vttRes.text).toContain('00:00:01.000 --> 00:00:03.500');
  });

  it('saves watch progress, toggles favourites, pairs mobile with host, and disconnects devices', async () => {
    const favRes = await request(app)
      .post(`/api/media/${mediaId}/favourite`)
      .set('Authorization', `Bearer ${ownerJwt}`);
    expect(favRes.status).toBe(200);
    expect(favRes.body.data.isFavourite).toBe(true);

    const progRes = await request(app)
      .post(`/api/media/${mediaId}/progress`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ positionSec: 60, durationSec: 120 });
    expect(progRes.status).toBe(200);
    expect(progRes.body.data.history.positionSec).toBe(60);

    // Pair with media host
    const pairRes = await request(app)
      .post('/api/media/hosts/pair')
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ pairingCode: 'FF-778899', deviceName: 'Galaxy S25', platform: 'ANDROID' });
    expect(pairRes.status).toBe(200);
    expect(pairRes.body.data.hostBaseUrl).toBe('http://192.168.1.25:4747');

    // Other user cannot disconnect owner's device
    const forbidDisconnect = await request(app)
      .delete(`/api/media/hosts/${hostId}/connections/${hostConnId}`)
      .set('Authorization', `Bearer ${otherJwt}`);
    expect(forbidDisconnect.status).toBe(403);

    // Owner disconnects paired device
    const okDisconnect = await request(app)
      .delete(`/api/media/hosts/${hostId}/connections/${hostConnId}`)
      .set('Authorization', `Bearer ${ownerJwt}`);
    expect(okDisconnect.status).toBe(200);
  });

  it('keeps helper contracts consistent and resolves LOCAL_HOST thumbnails', () => {
    expect(convertSrtToVtt('1\n00:00:00,500 --> 00:00:01,500\nHi')).toContain('00:00:00.500');
    expect(parseHttpRange('bytes=0-4', 10)).toEqual({ start: 0, end: 4 });

    const now = new Date();
    const dto = toMediaItemDto({
      id: 'm1',
      ownerId: 'u1',
      title: 'Local Movie',
      description: null,
      mediaType: 'MOVIE',
      thumbnailUrl: '/thumbnails/abc123.jpg',
      backdropUrl: null,
      durationSec: 2067,
      releaseYear: null,
      isPrivate: true,
      isSampleDemo: false,
      createdAt: now,
      updatedAt: now,
      metadata: null,
      subtitles: [],
      sources: [
        {
          id: 's1',
          mediaId: 'm1',
          hostId: 'h1',
          sourceType: 'LOCAL_HOST',
          filePathOrKey: 'abc123',
          hlsManifestPath: null,
          mimeType: 'video/mp4',
          containerFormat: 'mp4',
          videoCodec: 'h264',
          audioCodec: 'aac',
          width: 1920,
          height: 1080,
          bitrateKbps: 2800,
          fileSizeBytes: BigInt(1024),
          transcodeStatus: 'READY',
          createdAt: now,
          updatedAt: now,
          host: {
            id: 'h1',
            ownerId: 'u1',
            hostName: 'SNEH',
            hostSecretHash: 'hash',
            pairingCode: null,
            pairingExpires: null,
            localIp: '192.168.31.186',
            port: 4747,
            isOnline: true,
            lastHeartbeat: now,
            sharedFolders: [],
            createdAt: now,
            updatedAt: now,
          },
        },
      ],
    });
    expect(dto.thumbnailUrl).toBe('http://192.168.31.186:4747/thumbnails/abc123.jpg');
  });
});
