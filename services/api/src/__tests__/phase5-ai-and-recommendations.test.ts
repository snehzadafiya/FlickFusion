import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-phase5-api-'));
const subtitleDir = path.join(tmpDir, 'subtitles');
const mediaDir = path.join(tmpDir, 'media');
await fs.mkdir(subtitleDir, { recursive: true });
await fs.mkdir(mediaDir, { recursive: true });
await fs.writeFile(path.join(mediaDir, 'sample.mp4'), Buffer.from('mock-video-bytes'));

process.env.SUBTITLE_STORAGE_PATH = subtitleDir;
process.env.MEDIA_STORAGE_PATH = mediaDir;
process.env.AI_SERVICE_URL = '';

const ownerId = crypto.randomUUID();
const modId = crypto.randomUUID();
const outsiderId = crypto.randomUUID();

const ownerSessionId = crypto.randomUUID();
const modSessionId = crypto.randomUUID();
const outsiderSessionId = crypto.randomUUID();

const sciFiWatchedId = crypto.randomUUID();
const sciFiRecId = crypto.randomUUID();
const comedyId = crypto.randomUUID();
const privateMediaId = crypto.randomUUID();
const watchPartyMediaId = crypto.randomUUID();
const activeRoomId = crypto.randomUUID();

const now = new Date();
const users = [
  {
    id: ownerId,
    email: 'owner@flickfusion.test',
    username: 'ai_owner',
    role: 'USER' as const,
    isActive: true,
    deletedAt: null,
  },
  {
    id: modId,
    email: 'mod@flickfusion.test',
    username: 'ai_mod',
    role: 'MODERATOR' as const,
    isActive: true,
    deletedAt: null,
  },
  {
    id: outsiderId,
    email: 'outsider@flickfusion.test',
    username: 'ai_outsider',
    role: 'USER' as const,
    isActive: true,
    deletedAt: null,
  },
];

const future = new Date(Date.now() + 86_400_000);
const sessions = [
  { id: ownerSessionId, userId: ownerId, revokedAt: null, expiresAt: future },
  { id: modSessionId, userId: modId, revokedAt: null, expiresAt: future },
  { id: outsiderSessionId, userId: outsiderId, revokedAt: null, expiresAt: future },
];

const mediaList = [
  {
    id: sciFiWatchedId,
    ownerId,
    title: 'Orbit Frontier',
    description: 'Deep space reactor rescue mission',
    mediaType: 'MOVIE' as const,
    thumbnailUrl: null,
    backdropUrl: null,
    durationSec: 320,
    releaseYear: 2024,
    isPrivate: false,
    isSampleDemo: false,
    createdAt: now,
    updatedAt: now,
    metadata: {
      genres: ['Sci-Fi', 'Space'],
      castNames: ['Elena'],
      director: 'Alex',
      language: 'en',
      contentRating: 'PG-13',
      synopsis: 'Crew stabilizes the station core.',
      tags: ['space', 'orbit'],
    },
    sources: [
      {
        id: crypto.randomUUID(),
        mediaId: sciFiWatchedId,
        hostId: null,
        sourceType: 'UPLOADED' as const,
        filePathOrKey: 'sample.mp4',
        hlsManifestPath: null,
        mimeType: 'video/mp4',
        containerFormat: 'mp4',
        videoCodec: 'h264',
        audioCodec: 'aac',
        width: 1920,
        height: 1080,
        bitrateKbps: 2400,
        fileSizeBytes: BigInt(16),
        transcodeStatus: 'READY' as const,
        host: null,
      },
    ],
  },
  {
    id: sciFiRecId,
    ownerId: outsiderId,
    title: 'Nebula Station',
    description: 'Sci-Fi orbital survival thriller',
    mediaType: 'MOVIE' as const,
    thumbnailUrl: null,
    backdropUrl: null,
    durationSec: 280,
    releaseYear: 2025,
    isPrivate: false,
    isSampleDemo: false,
    createdAt: now,
    updatedAt: now,
    metadata: {
      genres: ['Sci-Fi', 'Space'],
      castNames: ['Kai'],
      director: 'Sam',
      language: 'en',
      contentRating: 'PG-13',
      synopsis: 'Astronauts repair oxygen systems.',
      tags: ['space'],
    },
    sources: [],
  },
  {
    id: comedyId,
    ownerId: outsiderId,
    title: 'Bakery Jokes',
    description: 'Weekend standup special',
    mediaType: 'CLIP' as const,
    thumbnailUrl: null,
    backdropUrl: null,
    durationSec: 120,
    releaseYear: 2023,
    isPrivate: false,
    isSampleDemo: false,
    createdAt: now,
    updatedAt: now,
    metadata: {
      genres: ['Comedy'],
      castNames: [],
      director: null,
      language: 'en',
      contentRating: null,
      synopsis: 'Coffee shop comedy hour.',
      tags: [],
    },
    sources: [],
  },
  {
    id: privateMediaId,
    ownerId: outsiderId,
    title: 'Secret Outsider Vault',
    description: 'Private file',
    mediaType: 'CLIP' as const,
    thumbnailUrl: null,
    backdropUrl: null,
    durationSec: 100,
    releaseYear: 2025,
    isPrivate: true,
    isSampleDemo: false,
    createdAt: now,
    updatedAt: now,
    metadata: null,
    sources: [],
  },
  {
    id: watchPartyMediaId,
    ownerId,
    title: 'Private Watch Party Screening',
    description: 'Shared only inside an active watch party',
    mediaType: 'CLIP' as const,
    thumbnailUrl: null,
    backdropUrl: null,
    durationSec: 240,
    releaseYear: 2026,
    isPrivate: true,
    isSampleDemo: false,
    createdAt: now,
    updatedAt: now,
    metadata: null,
    sources: [],
  },
];

const watchRooms = [
  {
    id: activeRoomId,
    mediaId: watchPartyMediaId,
    status: 'ACTIVE' as const,
    hostId: ownerId,
    participants: [{ userId: modId, leftAt: null as Date | null }],
  },
];

const subtitles: Array<{
  id: string;
  mediaId: string;
  language: string;
  label: string;
  format: 'SRT' | 'VTT';
  source: 'UPLOADED' | 'AI_GENERATED' | 'AI_TRANSLATED';
  fileUrl: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}> = [];

const transcriptChunks: Array<{
  id: string;
  mediaId: string;
  subtitleId: string | null;
  chunkIndex: number;
  startSec: number;
  endSec: number;
  text: string;
  embedding: number[];
  createdAt: Date;
}> = [];

const aiJobs: Array<{
  id: string;
  userId: string;
  mediaId: string | null;
  jobType: 'TRANSCRIBE_SUBTITLES' | 'TRANSLATE_SUBTITLES' | 'GENERATE_EMBEDDINGS' | 'RECOMMENDATIONS_REFRESH' | 'CHAT_MODERATION';
  status: 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  progressPct: number;
  inputPayload: unknown;
  resultData: unknown;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}> = [];

const reports: Array<{
  id: string;
  reporterId: string;
  targetUserId: string | null;
  targetType: 'USER' | 'MESSAGE' | 'WATCH_ROOM' | 'MEDIA';
  targetId: string;
  reason: string;
  details: string | null;
  status: 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED' | 'DISMISSED' | 'APPEALED';
  appealNote: string | null;
  createdAt: Date;
  updatedAt: Date;
}> = [
  {
    id: crypto.randomUUID(),
    reporterId: ownerId,
    targetUserId: outsiderId,
    targetType: 'MESSAGE',
    targetId: 'msg-1',
    reason: 'Suspicious spam link',
    details: 'Flagged for human check',
    status: 'OPEN',
    appealNote: null,
    createdAt: now,
    updatedAt: now,
  },
];

const favourites = [{ userId: ownerId, mediaId: sciFiWatchedId }];
const watchHistory: Array<{ userId: string; mediaId: string; positionSec: number; durationSec: number; completed: boolean }> = [
  { userId: ownerId, mediaId: sciFiWatchedId, positionSec: 320, durationSec: 320, completed: true },
];
const ratings: Array<{ userId: string; mediaId: string; score: number }> = [
  { userId: ownerId, mediaId: sciFiWatchedId, score: 5 },
];

const mockPrisma: Record<string, unknown> = {
  $queryRawUnsafe: vi.fn(async () => []),
  session: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const s = sessions.find((row) => row.id === where.id);
      if (!s) return null;
      const u = users.find((usr) => usr.id === s.userId)!;
      return { ...s, user: { isActive: u.isActive, deletedAt: u.deletedAt, role: u.role } };
    }),
  },
  userPreference: {
    findUnique: vi.fn(async () => ({ preferredSubtitleLang: 'en', pushNotifications: true })),
  },
  watchHistory: {
    findMany: vi.fn(async ({ where }: { where?: { userId?: string | { not?: string } } }) => {
      if (typeof where?.userId === 'string') return watchHistory.filter((h) => h.userId === where.userId);
      if (where?.userId && typeof where.userId === 'object' && where.userId.not) {
        return watchHistory.filter((h) => h.userId !== where.userId?.['not']);
      }
      return watchHistory;
    }),
  },
  favourite: {
    findMany: vi.fn(async ({ where }: { where?: { userId?: string | { not?: string } } }) => {
      if (typeof where?.userId === 'string') return favourites.filter((f) => f.userId === where.userId);
      if (where?.userId && typeof where.userId === 'object' && where.userId.not) {
        return favourites.filter((f) => f.userId !== where.userId?.['not']);
      }
      return favourites;
    }),
  },
  rating: {
    findMany: vi.fn(async ({ where }: { where?: { userId?: string | { not?: string } } }) => {
      if (typeof where?.userId === 'string') return ratings.filter((r) => r.userId === where.userId);
      return [];
    }),
  },
  media: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const m = mediaList.find((item) => item.id === where.id);
      if (!m) return null;
      return {
        ...m,
        subtitles: subtitles.filter((s) => s.mediaId === m.id),
      };
    }),
    findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
      const list = mediaList.filter((m) => {
        if (!where) return true;
        // Handle simple owner/public checks used in Phase 5 search & recommendations
        const str = JSON.stringify(where);
        if (str.includes(privateMediaId) && m.id !== privateMediaId) return false;
        if (str.includes(ownerId)) {
          return m.ownerId === ownerId || !m.isPrivate;
        }
        return !m.isPrivate;
      });
      return list.map((m) => ({
        ...m,
        subtitles: subtitles.filter((s) => s.mediaId === m.id),
        favourites: [],
        watchHistory: [],
        _count: { watchHistory: m.id === sciFiRecId ? 2 : 0, favourites: 0 },
      }));
    }),
  },
  subtitle: {
    findMany: vi.fn(async ({ where }: { where: { mediaId: string } }) =>
      subtitles.filter((s) => s.mediaId === where.mediaId),
    ),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const s = subtitles.find((row) => row.id === where.id);
      if (!s) return null;
      const m = mediaList.find((row) => row.id === s.mediaId)!;
      return { ...s, media: m };
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        id: crypto.randomUUID(),
        mediaId: String(data.mediaId),
        language: String(data.language),
        label: String(data.label),
        format: (data.format as 'SRT' | 'VTT') ?? 'VTT',
        source: (data.source as 'UPLOADED' | 'AI_GENERATED' | 'AI_TRANSLATED') ?? 'UPLOADED',
        fileUrl: String(data.fileUrl),
        isDefault: Boolean(data.isDefault),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      subtitles.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const s = subtitles.find((row) => row.id === where.id)!;
      Object.assign(s, data, { updatedAt: new Date() });
      return s;
    }),
    updateMany: vi.fn(async () => ({ count: 1 })),
    delete: vi.fn(async ({ where }: { where: { id: string } }) => {
      const idx = subtitles.findIndex((s) => s.id === where.id);
      if (idx >= 0) subtitles.splice(idx, 1);
      return { id: where.id };
    }),
  },
  transcriptChunk: {
    deleteMany: vi.fn(async ({ where }: { where: { mediaId?: string; subtitleId?: string } }) => {
      const before = transcriptChunks.length;
      for (let i = transcriptChunks.length - 1; i >= 0; i--) {
        const ch = transcriptChunks[i];
        if (
          (!where.mediaId || ch.mediaId === where.mediaId) &&
          (!where.subtitleId || ch.subtitleId === where.subtitleId)
        ) {
          transcriptChunks.splice(i, 1);
        }
      }
      return { count: before - transcriptChunks.length };
    }),
    createMany: vi.fn(
      async ({
        data,
      }: {
        data: Array<{
          mediaId: string;
          subtitleId: string | null;
          chunkIndex: number;
          startSec: number;
          endSec: number;
          text: string;
          embedding: number[];
        }>;
      }) => {
        for (const item of data) {
          transcriptChunks.push({
            id: crypto.randomUUID(),
            ...item,
            createdAt: new Date(),
          });
        }
        return { count: data.length };
      },
    ),
    findMany: vi.fn(
      async ({
        where,
      }: {
        where: { mediaId?: string | { in?: string[] }; startSec?: { lte?: number } };
      }) => {
        return transcriptChunks
          .filter((ch) => {
            if (typeof where.mediaId === 'string' && ch.mediaId !== where.mediaId) return false;
            if (
              where.mediaId &&
              typeof where.mediaId === 'object' &&
              Array.isArray(where.mediaId.in) &&
              !where.mediaId.in.includes(ch.mediaId)
            ) {
              return false;
            }
            if (where.startSec?.lte !== undefined && ch.startSec > where.startSec.lte) {
              return false;
            }
            return true;
          })
          .sort((a, b) => a.startSec - b.startSec);
      },
    ),
  },
  aIJob: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        id: crypto.randomUUID(),
        userId: String(data.userId),
        mediaId: (data.mediaId as string | null) ?? null,
        jobType: data.jobType as (typeof aiJobs)[0]['jobType'],
        status: (data.status as (typeof aiJobs)[0]['status']) ?? 'QUEUED',
        progressPct: Number(data.progressPct ?? 0),
        inputPayload: data.inputPayload ?? null,
        resultData: data.resultData ?? null,
        errorMessage: (data.errorMessage as string | null) ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      aiJobs.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const row = aiJobs.find((j) => j.id === where.id)!;
      Object.assign(row, data, { updatedAt: new Date() });
      return row;
    }),
    findMany: vi.fn(async ({ where }: { where: { userId: string; mediaId?: string } }) =>
      aiJobs.filter(
        (j) => j.userId === where.userId && (!where.mediaId || j.mediaId === where.mediaId),
      ),
    ),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      aiJobs.find((j) => j.id === where.id) ?? null,
    ),
  },
  report: {
    findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
      if (where?.status) return reports;
      return reports.filter((r) => r.reporterId === ownerId || r.targetUserId === ownerId);
    }),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      reports.find((r) => r.id === where.id) ?? null,
    ),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const r = reports.find((row) => row.id === where.id)!;
      Object.assign(r, data, { updatedAt: new Date() });
      return r;
    }),
  },
  notification: {
    create: vi.fn(async ({ data }: { data: { userId: string } }) => ({
      id: crypto.randomUUID(),
      ...data,
      readAt: null,
      createdAt: new Date(),
    })),
  },
  watchRoom: {
    findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
      const targetMediaId = typeof where?.mediaId === 'string' ? where.mediaId : undefined;
      const orClauses = Array.isArray(where?.OR)
        ? (where.OR as Array<Record<string, unknown>>)
        : [];
      let candidateUserId: string | undefined;
      for (const clause of orClauses) {
        if (typeof clause.hostId === 'string') candidateUserId = clause.hostId;
      }
      const match = watchRooms.find((r) => {
        if (targetMediaId && r.mediaId !== targetMediaId) return false;
        if (r.status !== 'ACTIVE' && r.status !== 'SCHEDULED') return false;
        if (!candidateUserId) return false;
        return (
          r.hostId === candidateUserId ||
          r.participants.some((p) => p.userId === candidateUserId && p.leftAt === null)
        );
      });
      return match ? { id: match.id } : null;
    }),
    findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
      const orClauses = Array.isArray(where?.OR)
        ? (where.OR as Array<Record<string, unknown>>)
        : [];
      let candidateUserId: string | undefined;
      for (const clause of orClauses) {
        if (typeof clause.hostId === 'string') candidateUserId = clause.hostId;
      }
      return watchRooms
        .filter((r) => {
          if (r.status !== 'ACTIVE' && r.status !== 'SCHEDULED') return false;
          if (!candidateUserId) return false;
          return (
            r.hostId === candidateUserId ||
            r.participants.some((p) => p.userId === candidateUserId && p.leftAt === null)
          );
        })
        .map((r) => ({ mediaId: r.mediaId }));
    }),
  },
};

vi.mock('../lib/prisma.js', () => ({
  prisma: mockPrisma,
}));

const { signAccessToken } = await import('../lib/crypto.js');
const { createApp } = await import('../app.js');

describe('FlickFusion Phase 5 AI Recommendations, Subtitles, Semantic Search & Assistant', () => {
  const app = createApp();
  const server = http.createServer(app);
  let ownerJwt = '';
  let modJwt = '';
  let outsiderJwt = '';

  beforeAll(async () => {
    ownerJwt = signAccessToken({ userId: ownerId, sessionId: ownerSessionId, role: 'USER' }).token;
    modJwt = signAccessToken({ userId: modId, sessionId: modSessionId, role: 'MODERATOR' }).token;
    outsiderJwt = signAccessToken({
      userId: outsiderId,
      sessionId: outsiderSessionId,
      role: 'USER',
    }).token;
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it('serves personalized recommendations (cold-start for new users, Sci-Fi match for owner)', async () => {
    const ownerRecs = await request(app)
      .get('/api/recommendations')
      .set('Authorization', `Bearer ${ownerJwt}`);
    expect(ownerRecs.status).toBe(200);
    expect(ownerRecs.body.data.items[0].media.id).toBe(sciFiRecId);

    const newUserRecs = await request(app)
      .get('/api/recommendations')
      .set('Authorization', `Bearer ${outsiderJwt}`);
    expect(newUserRecs.status).toBe(200);
    expect(newUserRecs.body.data.strategy).toBe('cold-start');
  });

  it('indexes subtitles, supports owner cue editing, protects spoilers, and runs semantic scene search', async () => {
    const srtPayload = `1
00:00:15,000 --> 00:00:21,000
Captain Elena stabilizes the oxygen pressure alarm on Deck B.

2
00:02:20,000 --> 00:02:26,000
SPOILER_ENDING: Reid confesses he sabotaged the reactor fuel cells.
`;
    const uploadRes = await request(app)
      .post(`/api/subtitles/media/${sciFiWatchedId}`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .field('language', 'en')
      .field('label', 'English AI Test')
      .attach('subtitle', Buffer.from(srtPayload, 'utf8'), 'orbit.srt');
    expect(uploadRes.status).toBe(201);
    const subId = uploadRes.body.data.subtitle.id as string;

    // Owner edits subtitle text
    const badEdit = await request(app)
      .patch(`/api/subtitles/${subId}`)
      .set('Authorization', `Bearer ${outsiderJwt}`)
      .send({ content: 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHack\n' });
    expect(badEdit.status).toBe(403);

    const updatedSrt = srtPayload.replace('Deck B', 'Deck C');
    const editRes = await request(app)
      .patch(`/api/subtitles/${subId}`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ content: updatedSrt, label: 'English Edited' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.subtitle.label).toBe('English Edited');

    // Spoiler-protected AI Assistant at 45s MUST NOT expose 140s spoiler chunk
    const assistantRes = await request(app)
      .post('/api/ai/assistant')
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({
        mediaId: sciFiWatchedId,
        question: 'Who sabotaged the reactor or what happened with the oxygen alarm?',
        currentPositionSec: 45,
      });
    expect(assistantRes.status).toBe(200);
    expect(assistantRes.body.data.spoilerProtected).toBe(true);
    expect(assistantRes.body.data.cutoffSec).toBe(45);
    expect(assistantRes.body.data.answer).toContain('Elena');
    expect(assistantRes.body.data.answer).not.toContain('SPOILER_ENDING');
    expect(assistantRes.body.data.answer).not.toContain('Reid');

    // Outsider cannot query private media assistant
    const privateAssistant = await request(app)
      .post('/api/ai/assistant')
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({
        mediaId: privateMediaId,
        question: 'Summarize',
        currentPositionSec: 30,
      });
    expect(privateAssistant.status).toBe(403);

    // Semantic video search locates timestamped scene hit on Deck C
    const searchRes = await request(app)
      .post('/api/ai/search')
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ query: 'oxygen pressure alarm Deck C', mediaId: sciFiWatchedId });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.hits.length).toBeGreaterThanOrEqual(1);
    expect(searchRes.body.data.hits[0].startSec).toBe(15);
  });

  it('queues AI transcription jobs cleanly and handles moderation + appeal + moderator review', async () => {
    const outsiderGen = await request(app)
      .post('/api/ai/subtitles/generate')
      .set('Authorization', `Bearer ${outsiderJwt}`)
      .send({ mediaId: sciFiWatchedId, modelSize: 'base' });
    expect(outsiderGen.status).toBe(403);

    const ownerGen = await request(app)
      .post('/api/ai/subtitles/generate')
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ mediaId: sciFiWatchedId, modelSize: 'tiny' });
    expect(ownerGen.status).toBe(202);
    expect(ownerGen.body.data.job.jobType).toBe('TRANSCRIBE_SUBTITLES');

    const modRes = await request(app)
      .post('/api/ai/moderate')
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ content: 'Visit http://bit.ly/free-nitro right now!' });
    expect(modRes.status).toBe(200);
    expect(modRes.body.data.flagged).toBe(true);
    expect(modRes.body.data.recommendation).toBe('FLAG_FOR_REVIEW');

    const reportId = reports[0].id;
    const appealRes = await request(app)
      .post(`/api/ai/reports/${reportId}/appeal`)
      .set('Authorization', `Bearer ${outsiderJwt}`)
      .send({ appealNote: 'This link was a false positive during watch party setup.' });
    expect(appealRes.status).toBe(200);
    expect(appealRes.body.data.report.status).toBe('APPEALED');

    const nonStaffReview = await request(app)
      .patch(`/api/ai/reports/${reportId}/review`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ status: 'RESOLVED' });
    expect(nonStaffReview.status).toBe(403);

    const staffReview = await request(app)
      .patch(`/api/ai/reports/${reportId}/review`)
      .set('Authorization', `Bearer ${modJwt}`)
      .send({ status: 'RESOLVED', note: 'Verified manually' });
    expect(staffReview.status).toBe(200);
    expect(staffReview.body.data.report.status).toBe('RESOLVED');
  });

  it('authorizes active watch party participants for private media AI assistant, scene search, and subtitles while blocking outsiders', async () => {
    const wpSrt = `1
00:00:10,000 --> 00:00:18,000
Marcus hands Priya the encrypted lantern key beside the harbor gate.

2
00:02:10,000 --> 00:02:18,000
FINALE_TWIST: Marcus was actually the undercover inspector all along.
`;
    const uploadRes = await request(app)
      .post(`/api/subtitles/media/${watchPartyMediaId}`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .field('language', 'en')
      .field('label', 'Watch Party English')
      .attach('subtitle', Buffer.from(wpSrt, 'utf8'), 'watch-party.srt');
    expect(uploadRes.status).toBe(201);

    // Active watch party guest (modId) can list subtitles, ask spoiler-safe assistant, and search scenes
    const guestSubs = await request(app)
      .get(`/api/subtitles/media/${watchPartyMediaId}`)
      .set('Authorization', `Bearer ${modJwt}`);
    expect(guestSubs.status).toBe(200);
    expect(guestSubs.body.data.subtitles.length).toBe(1);

    const guestAssistant = await request(app)
      .post('/api/ai/assistant')
      .set('Authorization', `Bearer ${modJwt}`)
      .send({
        mediaId: watchPartyMediaId,
        question: 'What happened at the harbor gate?',
        currentPositionSec: 30,
      });
    expect(guestAssistant.status).toBe(200);
    expect(guestAssistant.body.data.spoilerProtected).toBe(true);
    expect(guestAssistant.body.data.answer).toContain('lantern key');
    expect(guestAssistant.body.data.answer).not.toContain('FINALE_TWIST');

    const guestSearch = await request(app)
      .post('/api/ai/search')
      .set('Authorization', `Bearer ${modJwt}`)
      .send({
        query: 'encrypted lantern key harbor gate',
        mediaId: watchPartyMediaId,
      });
    expect(guestSearch.status).toBe(200);
    expect(guestSearch.body.data.hits.length).toBeGreaterThanOrEqual(1);
    expect(guestSearch.body.data.hits[0].startSec).toBe(10);

    // Non-participant outsider remains strictly blocked from private watch party media
    const outsiderSubs = await request(app)
      .get(`/api/subtitles/media/${watchPartyMediaId}`)
      .set('Authorization', `Bearer ${outsiderJwt}`);
    expect(outsiderSubs.status).toBe(403);

    const outsiderAssistant = await request(app)
      .post('/api/ai/assistant')
      .set('Authorization', `Bearer ${outsiderJwt}`)
      .send({
        mediaId: watchPartyMediaId,
        question: 'What happened at the harbor gate?',
        currentPositionSec: 30,
      });
    expect(outsiderAssistant.status).toBe(403);

    const outsiderSearch = await request(app)
      .post('/api/ai/search')
      .set('Authorization', `Bearer ${outsiderJwt}`)
      .send({
        query: 'encrypted lantern key harbor gate',
        mediaId: watchPartyMediaId,
      });
    expect(outsiderSearch.status).toBe(200);
    expect(outsiderSearch.body.data.hits).toEqual([]);
  });
});
