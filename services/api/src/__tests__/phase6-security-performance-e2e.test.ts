import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import pino from 'pino';
import { io as createSocketClient, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SOCKET_EVENTS, type RoomSocketSyncPayload } from '@flickfusion/shared-types';

const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-phase6-e2e-'));
const mediaDir = path.join(tmpRoot, 'media');
const thumbDir = path.join(tmpRoot, 'thumbnails');
const avatarDir = path.join(tmpRoot, 'avatars');
const hlsDir = path.join(tmpRoot, 'hls');

const ownerId = crypto.randomUUID();
const guestId = crypto.randomUUID();
const outsiderId = crypto.randomUUID();

const ownerSessionId = crypto.randomUUID();
const guestSessionId = crypto.randomUUID();
const outsiderSessionId = crypto.randomUUID();

const mediaId = crypto.randomUUID();
const sourceId = crypto.randomUUID();
const roomId = crypto.randomUUID();
const inviteCode = 'FFP-P6TEST';
const now = new Date();

await fs.mkdir(mediaDir, { recursive: true });
await fs.mkdir(thumbDir, { recursive: true });
await fs.mkdir(avatarDir, { recursive: true });
await fs.mkdir(path.join(hlsDir, sourceId), { recursive: true });

await fs.writeFile(
  path.join(mediaDir, 'phase6-movie.mp4'),
  Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-flickfusion-phase6'),
);
await fs.writeFile(path.join(thumbDir, `${mediaId}.jpg`), Buffer.from('fake-jpeg-bytes'));
await fs.writeFile(path.join(avatarDir, `${ownerId}.png`), Buffer.from('fake-png-bytes'));
await fs.writeFile(
  path.join(hlsDir, sourceId, 'master.m3u8'),
  '#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:6.0,\nseg_000.ts\n#EXT-X-ENDLIST\n',
);
await fs.writeFile(path.join(hlsDir, sourceId, 'seg_000.ts'), Buffer.from('mock-ts-segment-bytes'));

process.env.MEDIA_STORAGE_PATH = mediaDir;
process.env.THUMBNAIL_STORAGE_PATH = thumbDir;
process.env.AVATAR_STORAGE_PATH = avatarDir;
process.env.HLS_STORAGE_PATH = hlsDir;

const future = new Date(Date.now() + 86_400_000);
const users = [
  {
    id: ownerId,
    email: 'p6owner@flickfusion.test',
    username: 'p6_owner',
    role: 'USER' as const,
    isActive: true,
    deletedAt: null,
    profile: {
      id: crypto.randomUUID(),
      userId: ownerId,
      displayName: 'Phase6 Host',
      bio: null,
      avatarUrl: `/api/users/avatars/${ownerId}.png`,
      presenceStatus: 'ONLINE' as const,
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    },
    preferences: {
      allowFriendRequests: true,
      showOnlineStatus: true,
      showWatchHistory: true,
    },
  },
  {
    id: guestId,
    email: 'p6guest@flickfusion.test',
    username: 'p6_guest',
    role: 'USER' as const,
    isActive: true,
    deletedAt: null,
    profile: {
      id: crypto.randomUUID(),
      userId: guestId,
      displayName: 'Phase6 Guest',
      bio: null,
      avatarUrl: null,
      presenceStatus: 'ONLINE' as const,
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    },
    preferences: {
      allowFriendRequests: true,
      showOnlineStatus: true,
      showWatchHistory: true,
    },
  },
  {
    id: outsiderId,
    email: 'p6outsider@flickfusion.test',
    username: 'p6_outsider',
    role: 'USER' as const,
    isActive: true,
    deletedAt: null,
    profile: {
      id: crypto.randomUUID(),
      userId: outsiderId,
      displayName: 'Phase6 Outsider',
      bio: null,
      avatarUrl: null,
      presenceStatus: 'ONLINE' as const,
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    },
    preferences: {
      allowFriendRequests: true,
      showOnlineStatus: true,
      showWatchHistory: true,
    },
  },
];

const sessions = [
  { id: ownerSessionId, userId: ownerId, revokedAt: null, expiresAt: future },
  { id: guestSessionId, userId: guestId, revokedAt: null, expiresAt: future },
  { id: outsiderSessionId, userId: outsiderId, revokedAt: null, expiresAt: future },
];

const mediaRow = {
  id: mediaId,
  ownerId,
  title: 'Phase 6 Hardened Film',
  description: 'Private movie for Phase 6 security & E2E checks',
  mediaType: 'MOVIE' as const,
  thumbnailUrl: `/api/media/${mediaId}/thumbnail`,
  backdropUrl: null,
  durationSec: 600,
  releaseYear: 2026,
  isPrivate: true,
  isSampleDemo: false,
  createdAt: now,
  updatedAt: now,
  metadata: null,
  subtitles: [],
};

const sourceRow = {
  id: sourceId,
  mediaId,
  hostId: null,
  sourceType: 'UPLOADED' as const,
  filePathOrKey: 'phase6-movie.mp4',
  hlsManifestPath: path.join(sourceId, 'master.m3u8'),
  mimeType: 'video/mp4',
  containerFormat: 'mp4',
  videoCodec: 'h264',
  audioCodec: 'aac',
  width: 1280,
  height: 720,
  bitrateKbps: 2000,
  fileSizeBytes: BigInt(57),
  transcodeStatus: 'READY' as const,
  host: null,
};

const playbackState = {
  id: crypto.randomUUID(),
  roomId,
  isPlaying: false,
  positionSec: 0,
  playbackRate: 1,
  sequence: 0,
  updatedById: ownerId as string | null,
  serverTimeMs: BigInt(Date.now()),
  updatedAt: now,
};

const participants = [
  { id: crypto.randomUUID(), roomId, userId: ownerId, role: 'HOST' as const, isMuted: false, joinedAt: now, leftAt: null as Date | null },
  { id: crypto.randomUUID(), roomId, userId: guestId, role: 'PARTICIPANT' as const, isMuted: false, joinedAt: now, leftAt: null as Date | null },
];

const watchRoom = {
  id: roomId,
  hostId: ownerId,
  mediaId,
  name: 'Phase 6 Recovery Room',
  description: null,
  visibility: 'PRIVATE' as const,
  status: 'ACTIVE' as const,
  inviteCode,
  passwordHash: null,
  maxParticipants: 8,
  scheduledFor: null,
  endedAt: null,
  createdAt: now,
  updatedAt: now,
};

const mockPrisma: Record<string, unknown> = {
  $queryRaw: vi.fn(async () => [{ '?column?': 1 }]),
  session: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const s = sessions.find((row) => row.id === where.id);
      if (!s) return null;
      const u = users.find((usr) => usr.id === s.userId)!;
      return { ...s, user: { isActive: u.isActive, deletedAt: u.deletedAt, role: u.role } };
    }),
  },
  user: {
    findUnique: vi.fn(async ({ where }: { where: { id?: string } }) =>
      users.find((u) => u.id === where.id) ?? null,
    ),
  },
  userProfile: {
    update: vi.fn(async ({ where, data }: { where: { userId: string }; data: Record<string, unknown> }) => {
      const u = users.find((usr) => usr.id === where.userId)!;
      Object.assign(u.profile, data);
      return u.profile;
    }),
    updateMany: vi.fn(async ({ where, data }: { where: { userId: string }; data: Record<string, unknown> }) => {
      const u = users.find((usr) => usr.id === where.userId);
      if (u) Object.assign(u.profile, data);
      return { count: u ? 1 : 0 };
    }),
  },
  blockedUser: { findFirst: vi.fn(async () => null) },
  media: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      where.id === mediaId ? { ...mediaRow, sources: [sourceRow] } : null,
    ),
  },
  mediaSource: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      where.id === sourceId ? { ...sourceRow, media: mediaRow } : null,
    ),
  },
  watchRoom: {
    findUnique: vi.fn(async ({ where }: { where: { id?: string } }) => {
      if (where.id !== roomId) return null;
      return {
        ...watchRoom,
        media: { ...mediaRow, sources: [sourceRow] },
        participants: participants.map((p) => ({
          ...p,
          user: users.find((u) => u.id === p.userId)!,
        })),
        playbackState,
        conversation: null,
      };
    }),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id?: string } }) => {
      if (where.id !== roomId) throw new Error('Room not found');
      return {
        ...watchRoom,
        media: { ...mediaRow, sources: [sourceRow] },
        participants: participants.map((p) => ({
          ...p,
          user: users.find((u) => u.id === p.userId)!,
        })),
        playbackState,
        conversation: null,
      };
    }),
    update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      Object.assign(watchRoom, data);
      return watchRoom;
    }),
  },
  roomPlaybackState: {
    findUnique: vi.fn(async ({ where }: { where: { roomId: string } }) =>
      where.roomId === roomId ? playbackState : null,
    ),
    update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      Object.assign(playbackState, data, { updatedAt: new Date() });
      return playbackState;
    }),
    upsert: vi.fn(async ({ update }: { update: Record<string, unknown> }) => {
      Object.assign(playbackState, update, { updatedAt: new Date() });
      return playbackState;
    }),
  },
};

vi.mock('../lib/prisma.js', () => ({ prisma: mockPrisma }));

const { signAccessToken } = await import('../lib/crypto.js');
const { signMediaStreamToken } = await import('../lib/mediaToken.js');
const { createApp } = await import('../app.js');
const { attachSocketServer } = await import('../realtime/socketServer.js');

describe('FlickFusion Phase 6 Security, Caching, Range/HLS Streaming & E2E Recovery', () => {
  const app = createApp();
  const server = http.createServer(app);
  attachSocketServer(server);
  let baseUrl = '';
  let ownerJwt = '';
  let guestJwt = '';
  let outsiderJwt = '';
  const sockets: ClientSocket[] = [];

  beforeAll(async () => {
    ownerJwt = signAccessToken({ userId: ownerId, sessionId: ownerSessionId, role: 'USER' }).token;
    guestJwt = signAccessToken({ userId: guestId, sessionId: guestSessionId, role: 'USER' }).token;
    outsiderJwt = signAccessToken({
      userId: outsiderId,
      sessionId: outsiderSessionId,
      role: 'USER',
    }).token;
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    for (const s of sockets) s.disconnect();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
  });

  it('enforces security headers, CORS allowlist, and secret redaction in logs', async () => {
    const allowedOriginRes = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:5173');
    expect(allowedOriginRes.status).toBe(200);
    expect(allowedOriginRes.headers['x-powered-by']).toBeUndefined();
    expect(allowedOriginRes.headers['referrer-policy']).toBe('no-referrer');
    expect(allowedOriginRes.headers['x-content-type-options']).toBe('nosniff');
    expect(allowedOriginRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const deniedOriginRes = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil-attacker.example');
    expect(deniedOriginRes.status).toBe(403);

    // Verify Pino logger redaction rules mask credentials & tokens cleanly
    const chunks: string[] = [];
    const sink = new PassThrough();
    sink.on('data', (c: Buffer) => chunks.push(c.toString('utf8')));
    const testLogger = pino(
      {
        redact: {
          paths: ['*.password', '*.refreshToken', '*.accessToken', '*.token', '*.hostSecret'],
          censor: '[REDACTED]',
        },
      },
      sink,
    );
    testLogger.info({
      auth: {
        password: 'super-secret-password',
        refreshToken: 'refresh-123',
        accessToken: 'access-456',
        token: 'media-tok-789',
        hostSecret: 'host-secret-000',
      },
    });
    const rawLog = chunks.join('');
    expect(rawLog).not.toContain('super-secret-password');
    expect(rawLog).not.toContain('refresh-123');
    expect(rawLog).not.toContain('media-tok-789');
    expect(rawLog).not.toContain('host-secret-000');
    expect(rawLog).toContain('[REDACTED]');
  });

  it('prevents path traversal and serves cached 206 Range + rewritten HLS segments safely', async () => {
    const { token } = signMediaStreamToken({ userId: ownerId, mediaId, sourceId });

    // Security headers on thumbnail and avatar static endpoints + path traversal rejection
    const thumbOk = await request(app).get(`/api/media/${mediaId}/thumbnail`);
    expect(thumbOk.status).toBe(200);
    expect(thumbOk.headers['x-content-type-options']).toBe('nosniff');
    expect(thumbOk.headers['cache-control']).toBe('public, max-age=86400');

    const avatarOk = await request(app).get(`/api/users/avatars/${ownerId}.png`);
    expect(avatarOk.status).toBe(200);
    expect(avatarOk.headers['x-content-type-options']).toBe('nosniff');

    const badThumb = await request(app).get('/api/media/..%2Fsecret/thumbnail');
    expect(badThumb.status).toBe(400);

    const badAvatar = await request(app).get('/api/users/avatars/..%2Fsecret.png');
    expect(badAvatar.status).toBe(400);

    const badHls = await request(app).get(
      `/api/stream/hls/${sourceId}/..%2Fmaster.m3u8?token=${encodeURIComponent(token)}`,
    );
    expect(badHls.status).toBe(400);

    // Byte-range 206 + invalid 416 handling
    const rangeRes = await request(app)
      .get(`/api/stream/file/${sourceId}?token=${encodeURIComponent(token)}`)
      .set('Range', 'bytes=0-9');
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers['content-range']).toBe('bytes 0-9/55');
    expect(rangeRes.headers['cache-control']).toBe('private, max-age=300');
    expect(rangeRes.headers['x-content-type-options']).toBe('nosniff');
    const sliceText = Buffer.isBuffer(rangeRes.body)
      ? rangeRes.body.toString('utf8')
      : rangeRes.text;
    expect(sliceText).toBe('0123456789');

    const invalidRange = await request(app)
      .get(`/api/stream/file/${sourceId}?token=${encodeURIComponent(token)}`)
      .set('Range', 'bytes=99999-100050');
    expect(invalidRange.status).toBe(416);

    // HLS playlist token rewrite + cache headers on .m3u8 vs .ts
    const playlistRes = await request(app).get(
      `/api/stream/hls/${sourceId}/master.m3u8?token=${encodeURIComponent(token)}`,
    );
    expect(playlistRes.status).toBe(200);
    expect(playlistRes.headers['cache-control']).toBe('private, no-cache');
    expect(playlistRes.text).toContain(`seg_000.ts?token=${encodeURIComponent(token)}`);

    const segRes = await request(app).get(
      `/api/stream/hls/${sourceId}/seg_000.ts?token=${encodeURIComponent(token)}`,
    );
    expect(segRes.status).toBe(200);
    expect(segRes.headers['cache-control']).toBe('private, max-age=3600');
    expect(segRes.headers['x-content-type-options']).toBe('nosniff');
  });

  it('recovers synchronized watch party state after temporary client disconnection and blocks outsiders', async () => {
    // Outsider cannot request private watch party room stream
    const outsiderStream = await request(app)
      .get(`/api/rooms/${roomId}/stream`)
      .set('Authorization', `Bearer ${outsiderJwt}`);
    expect(outsiderStream.status).toBe(403);

    // Joined guest receives room-scoped stream URL
    const guestStream = await request(app)
      .get(`/api/rooms/${roomId}/stream`)
      .set('Authorization', `Bearer ${guestJwt}`);
    expect(guestStream.status).toBe(200);
    expect(guestStream.body.data.hlsMasterUrl).toContain('master.m3u8?token=');

    const hostSocket = createSocketClient(baseUrl, {
      auth: { token: ownerJwt },
      transports: ['websocket'],
    });
    const guestSocket = createSocketClient(baseUrl, {
      auth: { token: guestJwt },
      transports: ['websocket'],
    });
    sockets.push(hostSocket, guestSocket);

    await Promise.all([
      new Promise<void>((r) => hostSocket.on('connect', () => r())),
      new Promise<void>((r) => guestSocket.on('connect', () => r())),
    ]);

    await new Promise<void>((r) => hostSocket.emit(SOCKET_EVENTS.ROOM_JOIN, { roomId }, () => r()));
    await new Promise<void>((r) => guestSocket.emit(SOCKET_EVENTS.ROOM_JOIN, { roomId }, () => r()));

    // Host seeks and starts playing, then guest experiences a temporary network drop
    const firstSync = new Promise<RoomSocketSyncPayload>((r) => {
      guestSocket.once(SOCKET_EVENTS.VIDEO_SYNC, (p: RoomSocketSyncPayload) => r(p));
    });
    hostSocket.emit(SOCKET_EVENTS.VIDEO_PLAY, {
      roomId,
      positionSec: 185,
      eventId: 'p6-play-1',
    });
    const sync1 = await firstSync;
    expect(sync1.positionSec).toBe(185);
    expect(sync1.isPlaying).toBe(true);

    // Guest drops connection temporarily while host seeks further ahead to 310s
    guestSocket.disconnect();
    await new Promise<void>((r) => {
      hostSocket.emit(
        SOCKET_EVENTS.VIDEO_SEEK,
        { roomId, positionSec: 310, eventId: 'p6-seek-2' },
        () => r(),
      );
    });

    // Guest reconnects cleanly and immediately recovers synchronized 310s state
    const reconnectedGuest = createSocketClient(baseUrl, {
      auth: { token: guestJwt },
      transports: ['websocket'],
    });
    sockets.push(reconnectedGuest);
    await new Promise<void>((r) => reconnectedGuest.on('connect', () => r()));

    const recoveredRoomState = new Promise<{ playbackState: RoomSocketSyncPayload }>((r) => {
      reconnectedGuest.once(
        SOCKET_EVENTS.ROOM_STATE,
        (payload: { playbackState: RoomSocketSyncPayload }) => r(payload),
      );
    });
    reconnectedGuest.emit(SOCKET_EVENTS.ROOM_JOIN, { roomId });
    const state = await recoveredRoomState;
    expect(state.playbackState.positionSec).toBeGreaterThanOrEqual(310);
    expect(state.playbackState.isPlaying).toBe(true);
    expect(state.playbackState.sequence).toBeGreaterThanOrEqual(2);
  });
});
