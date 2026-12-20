import crypto from 'node:crypto';
import http from 'node:http';
import { io as createSocketClient, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SOCKET_EVENTS } from '@flickfusion/shared-types';

const hostId = crypto.randomUUID();
const friendId = crypto.randomUUID();
const outsiderId = crypto.randomUUID();

const hostSessionId = crypto.randomUUID();
const friendSessionId = crypto.randomUUID();
const outsiderSessionId = crypto.randomUUID();

const hostDeviceId = crypto.randomUUID();
const friendDeviceId = crypto.randomUUID();
const outsiderDeviceId = crypto.randomUUID();

const mediaHostId = crypto.randomUUID();
const hostMediaId = crypto.randomUUID();
const hostSourceId = crypto.randomUUID();
const hostRelaySecret = 'phase4-relay-secret-token-12345';

const now = new Date();

interface TestUser {
  id: string;
  email: string;
  username: string;
  role: 'USER';
  isActive: boolean;
  deletedAt: Date | null;
  profile: {
    id: string;
    userId: string;
    displayName: string;
    bio: string | null;
    avatarUrl: string | null;
    presenceStatus: 'ONLINE' | 'OFFLINE';
    lastSeenAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  };
  preferences: {
    userId: string;
    pushNotifications: boolean;
    allowFriendRequests: boolean;
    showOnlineStatus: boolean;
    showWatchHistory: boolean;
  };
}

const users: TestUser[] = [
  {
    id: hostId,
    email: 'voicehost@flickfusion.test',
    username: 'voice_host',
    role: 'USER',
    isActive: true,
    deletedAt: null,
    profile: {
      id: crypto.randomUUID(),
      userId: hostId,
      displayName: 'Voice Host',
      bio: null,
      avatarUrl: null,
      presenceStatus: 'ONLINE',
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    },
    preferences: {
      userId: hostId,
      pushNotifications: true,
      allowFriendRequests: true,
      showOnlineStatus: true,
      showWatchHistory: true,
    },
  },
  {
    id: friendId,
    email: 'voicefriend@flickfusion.test',
    username: 'voice_friend',
    role: 'USER',
    isActive: true,
    deletedAt: null,
    profile: {
      id: crypto.randomUUID(),
      userId: friendId,
      displayName: 'Voice Friend',
      bio: null,
      avatarUrl: null,
      presenceStatus: 'ONLINE',
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    },
    preferences: {
      userId: friendId,
      pushNotifications: true,
      allowFriendRequests: true,
      showOnlineStatus: true,
      showWatchHistory: true,
    },
  },
  {
    id: outsiderId,
    email: 'voiceoutsider@flickfusion.test',
    username: 'voice_outsider',
    role: 'USER',
    isActive: true,
    deletedAt: null,
    profile: {
      id: crypto.randomUUID(),
      userId: outsiderId,
      displayName: 'Voice Outsider',
      bio: null,
      avatarUrl: null,
      presenceStatus: 'ONLINE',
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    },
    preferences: {
      userId: outsiderId,
      pushNotifications: true,
      allowFriendRequests: true,
      showOnlineStatus: true,
      showWatchHistory: true,
    },
  },
];

const future = new Date(Date.now() + 86_400_000);
const sessions = [
  { id: hostSessionId, userId: hostId, deviceId: hostDeviceId, revokedAt: null, expiresAt: future },
  { id: friendSessionId, userId: friendId, deviceId: friendDeviceId, revokedAt: null, expiresAt: future },
  { id: outsiderSessionId, userId: outsiderId, deviceId: outsiderDeviceId, revokedAt: null, expiresAt: future },
];

const devices = [
  { id: hostDeviceId, userId: hostId, pushToken: null as string | null },
  { id: friendDeviceId, userId: friendId, pushToken: null as string | null },
  { id: outsiderDeviceId, userId: outsiderId, pushToken: null as string | null },
];

const hostSecretHash = crypto.createHash('sha256').update(hostRelaySecret).digest('hex');

const mediaHosts = [
  {
    id: mediaHostId,
    ownerId: hostId,
    hostName: 'Laptop-Host-Phase4',
    localIp: '192.168.1.50',
    port: 4747,
    isOnline: false,
    lastHeartbeat: null as Date | null,
    hostSecretHash,
    sharedFolders: ['C:\\Videos'],
    createdAt: now,
    updatedAt: now,
  },
];

const mediaRow = {
  id: hostMediaId,
  ownerId: hostId,
  title: 'Relay Sci-Fi Movie',
  description: null,
  mediaType: 'MOVIE' as const,
  thumbnailUrl: null,
  backdropUrl: null,
  durationSec: 120,
  releaseYear: 2025,
  isPrivate: false,
  isSampleDemo: false,
  createdAt: now,
  updatedAt: now,
  metadata: null,
  subtitles: [],
  sources: [
    {
      id: hostSourceId,
      mediaId: hostMediaId,
      hostId: mediaHostId,
      sourceType: 'LOCAL_HOST' as const,
      filePathOrKey: 'videos/relay-sample.mp4',
      mimeType: 'video/mp4',
      containerFormat: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
      width: 1920,
      height: 1080,
      bitrateKbps: 3500,
      fileSizeBytes: BigInt(44),
      hlsManifestPath: null,
      transcodeStatus: 'READY' as const,
      createdAt: now,
      updatedAt: now,
      host: mediaHosts[0],
    },
  ],
};

const friendships = [{ id: crypto.randomUUID(), userAId: hostId, userBId: friendId, createdAt: now }];
const blockedUsers: { id: string; blockerId: string; blockedId: string }[] = [];

const directConvId = crypto.randomUUID();
const conversations: {
  id: string;
  type: 'DIRECT' | 'GROUP' | 'WATCH_ROOM';
  title: string | null;
  watchRoomId: string | null;
  createdAt: Date;
  updatedAt: Date;
}[] = [
  {
    id: directConvId,
    type: 'DIRECT',
    title: null,
    watchRoomId: null,
    createdAt: now,
    updatedAt: now,
  },
];
const conversationMembers: {
  id: string;
  conversationId: string;
  userId: string;
  isAdmin: boolean;
  lastReadAt: Date | null;
  mutedUntil: Date | null;
  joinedAt: Date;
}[] = [
  {
    id: crypto.randomUUID(),
    conversationId: directConvId,
    userId: hostId,
    isAdmin: false,
    lastReadAt: now,
    mutedUntil: null,
    joinedAt: now,
  },
  {
    id: crypto.randomUUID(),
    conversationId: directConvId,
    userId: friendId,
    isAdmin: false,
    lastReadAt: now,
    mutedUntil: null,
    joinedAt: now,
  },
];
const messages: {
  id: string;
  conversationId: string;
  senderId: string;
  replyToId: string | null;
  type: 'TEXT' | 'IMAGE' | 'EMOJI' | 'SYSTEM';
  content: string;
  attachmentUrl: string | null;
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}[] = [];

const watchRooms: {
  id: string;
  hostId: string;
  mediaId: string | null;
  name: string;
  description: string | null;
  visibility: 'PRIVATE' | 'PUBLIC';
  status: 'ACTIVE' | 'SCHEDULED' | 'ENDED';
  inviteCode: string;
  passwordHash: string | null;
  maxParticipants: number;
  scheduledFor: Date | null;
  endedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}[] = [];
const roomParticipants: {
  id: string;
  roomId: string;
  userId: string;
  role: 'HOST' | 'MODERATOR' | 'PARTICIPANT';
  isMuted: boolean;
  joinedAt: Date;
  leftAt: Date | null;
}[] = [];
const roomInvitations: {
  id: string;
  roomId: string;
  inviterId: string;
  inviteeId: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED';
  createdAt: Date;
  updatedAt: Date;
}[] = [];
const playbackStates: {
  id: string;
  roomId: string;
  isPlaying: boolean;
  positionSec: number;
  playbackRate: number;
  sequence: number;
  updatedById: string | null;
  serverTimeMs: bigint;
  updatedAt: Date;
}[] = [];
const callSessions: {
  id: string;
  initiatorId: string;
  watchRoomId: string | null;
  callType: 'DIRECT_VOICE' | 'GROUP_VOICE' | 'ROOM_VOICE';
  status: 'RINGING' | 'ACTIVE' | 'ENDED' | 'MISSED' | 'DECLINED';
  startedAt: Date;
  endedAt: Date | null;
}[] = [];
const notifications: {
  id: string;
  userId: string;
  type:
    | 'MESSAGE'
    | 'FRIEND_REQUEST'
    | 'FRIEND_ACCEPTED'
    | 'ROOM_INVITATION'
    | 'ROOM_REMINDER'
    | 'MISSED_CALL'
    | 'MEDIA_READY'
    | 'SUBTITLE_READY'
    | 'SYSTEM';
  title: string;
  body: string;
  payload: Record<string, unknown> | null;
  readAt: Date | null;
  createdAt: Date;
}[] = [];

const findUser = (id: string) => users.find((u) => u.id === id) ?? null;

function hydrateConversation(conv: (typeof conversations)[0]) {
  return {
    ...conv,
    members: conversationMembers
      .filter((m) => m.conversationId === conv.id)
      .map((m) => ({ ...m, user: findUser(m.userId)! })),
    messages: [],
    watchRoom: null,
  };
}

function hydrateRoom(room: (typeof watchRooms)[0]) {
  const conv = conversations.find((c) => c.watchRoomId === room.id);
  const state = playbackStates.find((s) => s.roomId === room.id) ?? null;
  return {
    ...room,
    media: room.mediaId === hostMediaId ? mediaRow : null,
    participants: roomParticipants
      .filter((p) => p.roomId === room.id)
      .map((p) => ({ ...p, user: findUser(p.userId)! })),
    invitations: roomInvitations.filter((i) => i.roomId === room.id),
    playbackState: state,
    conversation: conv ? { id: conv.id } : null,
  };
}

const mockPrisma: Record<string, unknown> = {
  $transaction: vi.fn(async (arg: unknown) => {
    if (typeof arg === 'function') {
      return (arg as (tx: unknown) => Promise<unknown>)(mockPrisma);
    }
    return Promise.all(arg as Promise<unknown>[]);
  }),
  session: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const s = sessions.find((row) => row.id === where.id);
      if (!s) return null;
      const u = findUser(s.userId)!;
      return { ...s, user: { isActive: u.isActive, deletedAt: u.deletedAt, role: u.role } };
    }),
  },
  device: {
    findMany: vi.fn(async ({ where }: { where: { userId: string } }) =>
      devices.filter((d) => d.userId === where.userId),
    ),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: { pushToken?: string | null } }) => {
      const d = devices.find((row) => row.id === where.id)!;
      if (data.pushToken !== undefined) d.pushToken = data.pushToken;
      return d;
    }),
  },
  user: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => findUser(where.id)),
  },
  userProfile: {
    findUnique: vi.fn(async ({ where }: { where: { userId: string } }) => findUser(where.userId)?.profile ?? null),
    updateMany: vi.fn(async () => ({ count: 1 })),
  },
  userPreference: {
    findUnique: vi.fn(async ({ where }: { where: { userId: string } }) =>
      findUser(where.userId)?.preferences ?? null,
    ),
  },
  mediaHost: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      mediaHosts.find((h) => h.id === where.id) ?? null,
    ),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const h = mediaHosts.find((row) => row.id === where.id)!;
      Object.assign(h, data);
      return h;
    }),
  },
  media: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      where.id === hostMediaId ? mediaRow : null,
    ),
  },
  mediaSource: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      where.id === hostSourceId ? { ...mediaRow.sources[0], media: mediaRow } : null,
    ),
  },
  friendship: {
    findUnique: vi.fn(
      async ({ where }: { where: { userAId_userBId: { userAId: string; userBId: string } } }) =>
        friendships.find(
          (f) =>
            f.userAId === where.userAId_userBId.userAId &&
            f.userBId === where.userAId_userBId.userBId,
        ) ?? null,
    ),
  },
  blockedUser: {
    findFirst: vi.fn(
      async ({ where }: { where: { OR: Array<{ blockerId: string; blockedId: string }> } }) =>
        blockedUsers.find((b) =>
          where.OR.some((pair) => pair.blockerId === b.blockerId && pair.blockedId === b.blockedId),
        ) ?? null,
    ),
  },
  conversation: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const c = conversations.find((row) => row.id === where.id);
      return c ? hydrateConversation(c) : null;
    }),
    update: vi.fn(async ({ where }: { where: { id: string } }) => {
      const c = conversations.find((row) => row.id === where.id)!;
      c.updatedAt = new Date();
      return c;
    }),
  },
  conversationMember: {
    upsert: vi.fn(async () => ({ id: crypto.randomUUID() })),
    updateMany: vi.fn(async () => ({ count: 1 })),
  },
  message: {
    create: vi.fn(
      async ({
        data,
      }: {
        data: {
          conversationId: string;
          senderId: string;
          type: 'TEXT' | 'IMAGE' | 'EMOJI' | 'SYSTEM';
          content: string;
          attachmentUrl: string | null;
          replyToId: string | null;
        };
      }) => {
        const msg = {
          id: crypto.randomUUID(),
          conversationId: data.conversationId,
          senderId: data.senderId,
          type: data.type,
          content: data.content,
          attachmentUrl: data.attachmentUrl,
          replyToId: data.replyToId,
          editedAt: null,
          deletedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        messages.push(msg);
        return {
          ...msg,
          sender: findUser(msg.senderId)!,
          replyTo: null,
          reactions: [],
          receipts: [],
        };
      },
    ),
  },
  watchRoom: {
    findMany: vi.fn(
      async ({
        where,
      }: {
        where?: {
          visibility?: 'PUBLIC' | 'PRIVATE';
          status?: 'ACTIVE' | 'SCHEDULED' | 'ENDED' | { in?: string[]; not?: string };
        };
      }) => {
        const filtered = watchRooms.filter((r) => {
          if (where?.visibility && r.visibility !== where.visibility) return false;
          if (typeof where?.status === 'string' && r.status !== where.status) return false;
          if (
            where?.status &&
            typeof where.status === 'object' &&
            Array.isArray(where.status.in) &&
            !where.status.in.includes(r.status)
          ) {
            return false;
          }
          if (
            where?.status &&
            typeof where.status === 'object' &&
            where.status.not &&
            r.status === where.status.not
          ) {
            return false;
          }
          return true;
        });
        return filtered.map(hydrateRoom);
      },
    ),
    findUnique: vi.fn(async ({ where }: { where: { id?: string; inviteCode?: string } }) => {
      const r = watchRooms.find(
        (row) => (where.id && row.id === where.id) || (where.inviteCode && row.inviteCode === where.inviteCode),
      );
      return r ? hydrateRoom(r) : null;
    }),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const r = watchRooms.find((row) => row.id === where.id)!;
      return hydrateRoom(r);
    }),
    create: vi.fn(
      async ({
        data,
      }: {
        data: {
          hostId: string;
          mediaId: string | null;
          name: string;
          description: string | null;
          visibility: 'PRIVATE' | 'PUBLIC';
          status: 'ACTIVE' | 'SCHEDULED';
          inviteCode: string;
          passwordHash: string | null;
          maxParticipants: number;
          scheduledFor?: Date | null;
          playbackState: {
            create: {
              isPlaying: boolean;
              positionSec: number;
              playbackRate: number;
              sequence: number;
              updatedById: string;
              serverTimeMs: bigint;
            };
          };
        };
      }) => {
        const roomId = crypto.randomUUID();
        const room = {
          id: roomId,
          hostId: data.hostId,
          mediaId: data.mediaId,
          name: data.name,
          description: data.description,
          visibility: data.visibility,
          status: data.status,
          inviteCode: data.inviteCode,
          passwordHash: data.passwordHash,
          maxParticipants: data.maxParticipants,
          scheduledFor: data.scheduledFor ?? null,
          endedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        watchRooms.push(room);
        roomParticipants.push({
          id: crypto.randomUUID(),
          roomId,
          userId: data.hostId,
          role: 'HOST',
          isMuted: false,
          joinedAt: new Date(),
          leftAt: null,
        });
        playbackStates.push({
          id: crypto.randomUUID(),
          roomId,
          ...data.playbackState.create,
          updatedAt: new Date(),
        });
        const conv = {
          id: crypto.randomUUID(),
          type: 'WATCH_ROOM' as const,
          title: data.name,
          watchRoomId: roomId,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        conversations.push(conv);
        conversationMembers.push({
          id: crypto.randomUUID(),
          conversationId: conv.id,
          userId: data.hostId,
          isAdmin: true,
          lastReadAt: new Date(),
          mutedUntil: null,
          joinedAt: new Date(),
        });
        return hydrateRoom(room);
      },
    ),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const room = watchRooms.find((r) => r.id === where.id)!;
      Object.assign(room, data, { updatedAt: new Date() });
      return hydrateRoom(room);
    }),
  },
  roomParticipant: {
    findUnique: vi.fn(
      async ({ where }: { where: { roomId_userId: { roomId: string; userId: string } } }) =>
        roomParticipants.find(
          (p) =>
            p.roomId === where.roomId_userId.roomId && p.userId === where.roomId_userId.userId,
        ) ?? null,
    ),
    upsert: vi.fn(
      async ({
        where,
        update,
        create,
      }: {
        where: { roomId_userId: { roomId: string; userId: string } };
        update: Record<string, unknown>;
        create: { roomId: string; userId: string; role: 'HOST' | 'PARTICIPANT' };
      }) => {
        const existing = roomParticipants.find(
          (p) =>
            p.roomId === where.roomId_userId.roomId && p.userId === where.roomId_userId.userId,
        );
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const row = {
          id: crypto.randomUUID(),
          ...create,
          isMuted: false,
          joinedAt: new Date(),
          leftAt: null,
        };
        roomParticipants.push(row);
        return row;
      },
    ),
  },
  roomInvitation: {
    findFirst: vi.fn(async ({ where }: { where: { roomId: string; inviteeId: string } }) =>
      roomInvitations.find((i) => i.roomId === where.roomId && i.inviteeId === where.inviteeId) ?? null,
    ),
    upsert: vi.fn(
      async ({
        create,
      }: {
        create: { roomId: string; inviterId: string; inviteeId: string; status: 'PENDING' };
      }) => {
        const row = {
          id: crypto.randomUUID(),
          ...create,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        roomInvitations.push(row);
        const room = watchRooms.find((r) => r.id === row.roomId)!;
        return {
          ...row,
          room: { name: room.name, inviteCode: room.inviteCode },
          inviter: findUser(row.inviterId)!,
        };
      },
    ),
  },
  callSession: {
    create: vi.fn(
      async ({
        data,
      }: {
        data: {
          initiatorId: string;
          watchRoomId: string | null;
          callType: 'DIRECT_VOICE' | 'GROUP_VOICE' | 'ROOM_VOICE';
          status: 'RINGING' | 'ACTIVE';
        };
      }) => {
        const row = {
          id: crypto.randomUUID(),
          initiatorId: data.initiatorId,
          watchRoomId: data.watchRoomId,
          callType: data.callType,
          status: data.status,
          startedAt: new Date(),
          endedAt: null,
        };
        callSessions.push(row);
        return row;
      },
    ),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const row = callSessions.find((c) => c.id === where.id);
      return row ? { ...row, initiator: findUser(row.initiatorId)! } : null;
    }),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const row = callSessions.find((c) => c.id === where.id)!;
      return { ...row, initiator: findUser(row.initiatorId)! };
    }),
    findMany: vi.fn(async ({ where }: { where?: { id?: { in?: string[] }; status?: { in?: string[] } } }) =>
      callSessions.filter(
        (c) =>
          (!where?.id?.in || where.id.in.includes(c.id)) &&
          (!where?.status?.in || where.status.in.includes(c.status)),
      ),
    ),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const row = callSessions.find((c) => c.id === where.id)!;
      Object.assign(row, data);
      return row;
    }),
  },
  notification: {
    create: vi.fn(
      async ({
        data,
      }: {
        data: {
          userId: string;
          type: (typeof notifications)[0]['type'];
          title: string;
          body: string;
          payload?: Record<string, unknown>;
        };
      }) => {
        const row = {
          id: crypto.randomUUID(),
          userId: data.userId,
          type: data.type,
          title: data.title,
          body: data.body,
          payload: data.payload ?? null,
          readAt: null,
          createdAt: new Date(),
        };
        notifications.push(row);
        return row;
      },
    ),
    findMany: vi.fn(
      async ({
        where,
        take,
      }: {
        where: { userId: string; readAt?: null };
        take?: number;
      }) => {
        const list = notifications
          .filter((n) => n.userId === where.userId && (where.readAt === undefined || n.readAt === null))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return take ? list.slice(0, take) : list;
      },
    ),
    count: vi.fn(async ({ where }: { where: { userId: string; readAt?: null } }) =>
      notifications.filter(
        (n) => n.userId === where.userId && (where.readAt === undefined || n.readAt === null),
      ).length,
    ),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      notifications.find((n) => n.id === where.id) ?? null,
    ),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: { readAt: Date } }) => {
      const row = notifications.find((n) => n.id === where.id)!;
      row.readAt = data.readAt;
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: { where: { userId: string; readAt?: null }; data: { readAt: Date } }) => {
      let count = 0;
      for (const n of notifications) {
        if (n.userId === where.userId && n.readAt === null) {
          n.readAt = data.readAt;
          count += 1;
        }
      }
      return { count };
    }),
    delete: vi.fn(async ({ where }: { where: { id: string } }) => {
      const idx = notifications.findIndex((n) => n.id === where.id);
      if (idx >= 0) notifications.splice(idx, 1);
      return { id: where.id };
    }),
  },
};

vi.mock('../lib/prisma.js', () => ({
  prisma: mockPrisma,
}));

const { signAccessToken } = await import('../lib/crypto.js');
const { createApp } = await import('../app.js');
const { attachSocketServer } = await import('../realtime/socketServer.js');

describe('FlickFusion Phase 4 Voice, Notifications, Scheduling & Remote Relay', () => {
  const app = createApp();
  const httpServer = http.createServer(app);
  const io = attachSocketServer(httpServer);

  let baseUrl = '';
  let hostJwt = '';
  let friendJwt = '';
  let outsiderJwt = '';
  const openSockets: ClientSocket[] = [];

  beforeAll(async () => {
    hostJwt = signAccessToken({ userId: hostId, sessionId: hostSessionId, role: 'USER' }).token;
    friendJwt = signAccessToken({ userId: friendId, sessionId: friendSessionId, role: 'USER' })
      .token;
    outsiderJwt = signAccessToken({
      userId: outsiderId,
      sessionId: outsiderSessionId,
      role: 'USER',
    }).token;

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        if (addr && typeof addr !== 'string') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    for (const s of openSockets) {
      s.disconnect();
    }
    await new Promise<void>((resolve) => {
      void io.close(() => {
        httpServer.close(() => resolve());
      });
    });
  });

  it('registers push token, enforces notification permissions, and respects push preferences', async () => {
    const pushRes = await request(app)
      .post('/api/devices/push-token')
      .set('Authorization', `Bearer ${friendJwt}`)
      .send({ pushToken: 'ExponentPushToken[phase4TestToken1234]' });
    expect(pushRes.status).toBe(200);
    expect(pushRes.body.data.registered).toBe(true);
    expect(devices.find((d) => d.userId === friendId)?.pushToken).toBe(
      'ExponentPushToken[phase4TestToken1234]',
    );

    const friendSocket = createSocketClient(baseUrl, {
      auth: { token: friendJwt },
      transports: ['polling', 'websocket'],
    });
    openSockets.push(friendSocket);
    await new Promise<void>((resolve) => friendSocket.on('connect', () => resolve()));

    const notifEventPromise = new Promise<{ id: string; type: string }>((resolve) => {
      friendSocket.once(SOCKET_EVENTS.NOTIFICATION_NEW, (n) => resolve(n));
    });

    const sendMsgRes = await request(app)
      .post(`/api/messages/conversation/${directConvId}`)
      .set('Authorization', `Bearer ${hostJwt}`)
      .send({ type: 'TEXT', content: 'Are we starting movie night?' });
    expect(sendMsgRes.status).toBe(201);

    const pushedNotif = await notifEventPromise;
    expect(pushedNotif.type).toBe('MESSAGE');

    const listRes = await request(app)
      .get('/api/notifications?unreadOnly=true')
      .set('Authorization', `Bearer ${friendJwt}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.unreadCount).toBeGreaterThanOrEqual(1);

    // Outsider cannot read or delete friend's notification
    const forbiddenRead = await request(app)
      .post(`/api/notifications/${pushedNotif.id}/read`)
      .set('Authorization', `Bearer ${outsiderJwt}`);
    expect(forbiddenRead.status).toBe(403);

    const readRes = await request(app)
      .post(`/api/notifications/${pushedNotif.id}/read`)
      .set('Authorization', `Bearer ${friendJwt}`);
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.notification.readAt).toBeTruthy();

    // Turning off pushNotifications suppresses MESSAGE notifications
    const friendUser = users.find((u) => u.id === friendId)!;
    friendUser.preferences.pushNotifications = false;
    const beforeCount = notifications.filter((n) => n.userId === friendId).length;
    await request(app)
      .post(`/api/messages/conversation/${directConvId}`)
      .set('Authorization', `Bearer ${hostJwt}`)
      .send({ type: 'TEXT', content: 'Muted notification check' });
    const afterCount = notifications.filter((n) => n.userId === friendId).length;
    expect(afterCount).toBe(beforeCount);
    friendUser.preferences.pushNotifications = true;

    const delRes = await request(app)
      .delete(`/api/notifications/${pushedNotif.id}`)
      .set('Authorization', `Bearer ${friendJwt}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted).toBe(true);
  });

  it('supports scheduled watch parties, reminders, public discovery, and watch party voice channels', async () => {
    const scheduledIso = new Date(Date.now() + 30 * 60_000).toISOString();
    const createScheduledRes = await request(app)
      .post('/api/rooms')
      .set('Authorization', `Bearer ${hostJwt}`)
      .send({
        name: 'Late Night Sci-Fi',
        visibility: 'PUBLIC',
        mediaId: hostMediaId,
        scheduledFor: scheduledIso,
      });
    expect(createScheduledRes.status).toBe(201);
    const room = createScheduledRes.body.data.room;
    expect(room.status).toBe('SCHEDULED');

    const upcomingRes = await request(app)
      .get('/api/rooms/upcoming')
      .set('Authorization', `Bearer ${hostJwt}`);
    expect(upcomingRes.status).toBe(200);
    expect(upcomingRes.body.data.rooms.some((r: { id: string }) => r.id === room.id)).toBe(true);

    const inviteRes = await request(app)
      .post(`/api/rooms/${room.id}/invite`)
      .set('Authorization', `Bearer ${hostJwt}`)
      .send({ friendUserId: friendId });
    expect(inviteRes.status).toBe(201);

    const friendSocket = createSocketClient(baseUrl, {
      auth: { token: friendJwt },
      transports: ['polling', 'websocket'],
    });
    const hostSocket = createSocketClient(baseUrl, {
      auth: { token: hostJwt },
      transports: ['polling', 'websocket'],
    });
    const outsiderSocket = createSocketClient(baseUrl, {
      auth: { token: outsiderJwt },
      transports: ['polling', 'websocket'],
    });
    openSockets.push(friendSocket, hostSocket, outsiderSocket);

    await Promise.all([
      new Promise<void>((resolve) => friendSocket.on('connect', () => resolve())),
      new Promise<void>((resolve) => hostSocket.on('connect', () => resolve())),
      new Promise<void>((resolve) => outsiderSocket.on('connect', () => resolve())),
    ]);

    const reminderPromise = new Promise<{ roomId: string; roomName: string }>((resolve) => {
      friendSocket.once(SOCKET_EVENTS.ROOM_REMINDER, (payload) => resolve(payload));
    });

    const remindRes = await request(app)
      .post(`/api/rooms/${room.id}/remind`)
      .set('Authorization', `Bearer ${hostJwt}`);
    expect(remindRes.status).toBe(200);
    expect(remindRes.body.data.notifiedCount).toBeGreaterThanOrEqual(1);
    const reminderEvent = await reminderPromise;
    expect(reminderEvent.roomId).toBe(room.id);

    const startRes = await request(app)
      .post(`/api/rooms/${room.id}/start`)
      .set('Authorization', `Bearer ${hostJwt}`);
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.room.status).toBe('ACTIVE');

    const publicRes = await request(app)
      .get('/api/rooms/public')
      .set('Authorization', `Bearer ${friendJwt}`);
    expect(publicRes.status).toBe(200);
    expect(publicRes.body.data.rooms.some((r: { id: string }) => r.id === room.id)).toBe(true);

    // Join watch room & enter Watch Party Voice Channel
    await request(app)
      .post(`/api/rooms/${room.id}/join`)
      .set('Authorization', `Bearer ${friendJwt}`)
      .send({});

    await new Promise<void>((resolve) => {
      hostSocket.emit(SOCKET_EVENTS.ROOM_JOIN, { roomId: room.id }, () => resolve());
    });
    await new Promise<void>((resolve) => {
      friendSocket.emit(SOCKET_EVENTS.ROOM_JOIN, { roomId: room.id }, () => resolve());
    });

    // Outsider who has NOT joined the watch room cannot join its voice channel
    const outsiderVoiceAck = await new Promise<{ ok: boolean }>((resolve) => {
      outsiderSocket.emit(SOCKET_EVENTS.VOICE_JOIN, { roomId: room.id }, (ack: { ok: boolean }) =>
        resolve(ack),
      );
    });
    expect(outsiderVoiceAck.ok).toBe(false);

    const hostVoiceAck = await new Promise<{ ok: boolean; data: { participants: unknown[] } }>(
      (resolve) => {
        hostSocket.emit(SOCKET_EVENTS.VOICE_JOIN, { roomId: room.id }, (ack: { ok: boolean; data: { participants: unknown[] } }) =>
          resolve(ack),
        );
      },
    );
    expect(hostVoiceAck.ok).toBe(true);

    const rosterPromise = new Promise<{
      roomId: string;
      participants: Array<{ userId: string; isMuted: boolean }>;
    }>((resolve) => {
      hostSocket.once(SOCKET_EVENTS.VOICE_PARTICIPANTS, (p) => resolve(p));
    });
    await new Promise<void>((resolve) => {
      friendSocket.emit(SOCKET_EVENTS.VOICE_JOIN, { roomId: room.id }, () => resolve());
    });
    const joinedRoster = await rosterPromise;
    expect(joinedRoster.participants.length).toBe(2);

    const mutePromise = new Promise<{
      roomId: string;
      participants: Array<{ userId: string; isMuted: boolean }>;
    }>((resolve) => {
      hostSocket.once(SOCKET_EVENTS.VOICE_PARTICIPANTS, (p) => resolve(p));
    });
    friendSocket.emit(SOCKET_EVENTS.VOICE_MUTE, { roomId: room.id, isMuted: true });
    const mutedRoster = await mutePromise;
    expect(mutedRoster.participants.find((p) => p.userId === friendId)?.isMuted).toBe(true);
  });

  it('handles 1:1 WebRTC voice call lifecycle, missed calls, and blocks unauthorized signaling', async () => {
    const iceRes = await request(app)
      .get('/api/calls/ice-config')
      .set('Authorization', `Bearer ${hostJwt}`);
    expect(iceRes.status).toBe(200);
    expect(iceRes.body.data.sfuRecommendedThreshold).toBe(6);

    const hostSocket = createSocketClient(baseUrl, {
      auth: { token: hostJwt },
      transports: ['polling', 'websocket'],
    });
    const friendSocket = createSocketClient(baseUrl, {
      auth: { token: friendJwt },
      transports: ['polling', 'websocket'],
    });
    const outsiderSocket = createSocketClient(baseUrl, {
      auth: { token: outsiderJwt },
      transports: ['polling', 'websocket'],
    });
    openSockets.push(hostSocket, friendSocket, outsiderSocket);

    await Promise.all([
      new Promise<void>((resolve) => hostSocket.on('connect', () => resolve())),
      new Promise<void>((resolve) => friendSocket.on('connect', () => resolve())),
      new Promise<void>((resolve) => outsiderSocket.on('connect', () => resolve())),
    ]);

    const invitePromise = new Promise<{ id: string; status: string }>((resolve) => {
      friendSocket.once(SOCKET_EVENTS.CALL_INVITE, (call) => resolve(call));
    });

    const startCallRes = await request(app)
      .post('/api/calls/start')
      .set('Authorization', `Bearer ${hostJwt}`)
      .send({ conversationId: directConvId, callType: 'DIRECT_VOICE' });
    expect(startCallRes.status).toBe(201);
    const callId = startCallRes.body.data.call.id;

    const invited = await invitePromise;
    expect(invited.id).toBe(callId);
    expect(invited.status).toBe('RINGING');

    // Outsider cannot accept or relay WebRTC offers for this call
    const badAccept = await request(app)
      .post(`/api/calls/${callId}/accept`)
      .set('Authorization', `Bearer ${outsiderJwt}`);
    expect(badAccept.status).toBe(403);

    const badRelay = await new Promise<{ ok: boolean }>((resolve) => {
      outsiderSocket.emit(
        SOCKET_EVENTS.CALL_OFFER,
        { targetUserId: friendId, callId, sdp: { type: 'offer', sdp: 'fake' } },
        (ack: { ok: boolean }) => resolve(ack),
      );
    });
    expect(badRelay.ok).toBe(false);

    // Friend accepts call and host/friend exchange offer/answer
    const acceptRes = await request(app)
      .post(`/api/calls/${callId}/accept`)
      .set('Authorization', `Bearer ${friendJwt}`);
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.call.status).toBe('ACTIVE');

    const offerPromise = new Promise<{ fromUserId: string; sdp: { type: string } }>((resolve) => {
      friendSocket.once(SOCKET_EVENTS.CALL_OFFER, (p) => resolve(p));
    });
    const offerAck = await new Promise<{ ok: boolean }>((resolve) => {
      hostSocket.emit(
        SOCKET_EVENTS.CALL_OFFER,
        { targetUserId: friendId, callId, sdp: { type: 'offer', sdp: 'v=0\r\nm=audio...' } },
        (ack: { ok: boolean }) => resolve(ack),
      );
    });
    expect(offerAck.ok).toBe(true);
    const receivedOffer = await offerPromise;
    expect(receivedOffer.fromUserId).toBe(hostId);

    const endRes = await request(app)
      .post(`/api/calls/${callId}/end`)
      .set('Authorization', `Bearer ${hostJwt}`);
    expect(endRes.status).toBe(200);
    expect(endRes.body.data.call.status).toBe('ENDED');

    // Ringing call cancelled by caller triggers MISSED status & MISSED_CALL notification
    const missedCallRes = await request(app)
      .post('/api/calls/start')
      .set('Authorization', `Bearer ${hostJwt}`)
      .send({ conversationId: directConvId, callType: 'DIRECT_VOICE' });
    const missedId = missedCallRes.body.data.call.id;
    const cancelRes = await request(app)
      .post(`/api/calls/${missedId}/end`)
      .set('Authorization', `Bearer ${hostJwt}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.call.status).toBe('MISSED');
    expect(
      notifications.some((n) => n.userId === friendId && n.type === 'MISSED_CALL'),
    ).toBe(true);
  });

  it('streams byte ranges over the authenticated /host-relay remote tunnel with 206 Partial Content', async () => {
    // Reject invalid host relay secret
    await new Promise<void>((resolve) => {
      const badHostSocket = createSocketClient(`${baseUrl}/host-relay`, {
        auth: { hostId: mediaHostId, hostSecret: 'wrong-secret' },
        transports: ['polling', 'websocket'],
      });
      openSockets.push(badHostSocket);
      badHostSocket.on('connect_error', () => {
        badHostSocket.disconnect();
        resolve();
      });
    });

    // Connect authorized media host relay tunnel
    const hostRelaySocket = createSocketClient(`${baseUrl}/host-relay`, {
      auth: { hostId: mediaHostId, hostSecret: hostRelaySecret },
      transports: ['polling', 'websocket'],
    });
    openSockets.push(hostRelaySocket);
    await new Promise<void>((resolve) => hostRelaySocket.on('connect', () => resolve()));

    const fullPayload = Buffer.from('FLICKFUSION-REMOTE-RELAY-VIDEO-BYTES-012345');
    hostRelaySocket.on(
      'host:stream_range',
      (
        reqPayload: { sourceId: string; start: number; end: number },
        ack: (res: Record<string, unknown>) => void,
      ) => {
        const end = Math.min(reqPayload.end, fullPayload.length - 1);
        const slice = fullPayload.subarray(reqPayload.start, end + 1);
        ack({
          ok: true,
          statusCode: 206,
          contentType: 'video/mp4',
          totalSize: fullPayload.length,
          start: reqPayload.start,
          end,
          chunkBase64: slice.toString('base64'),
        });
      },
    );

    const accessRes = await request(app)
      .get(`/api/stream/${hostMediaId}/access?mode=relay`)
      .set('Authorization', `Bearer ${friendJwt}`);
    expect(accessRes.status).toBe(200);
    expect(accessRes.body.data.remoteRelayAvailable).toBe(true);
    expect(accessRes.body.data.remoteRelayUrl).toContain('/api/stream/relay/');

    const relayPath = accessRes.body.data.remoteRelayUrl as string;
    const rangeRes = await request(app).get(relayPath).set('Range', 'bytes=0-15');
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers['content-range']).toBe(`bytes 0-15/${fullPayload.length}`);
    expect(Buffer.from(rangeRes.body).toString('utf-8')).toBe('FLICKFUSION-REMO');

    const badTokenRes = await request(app).get(`/api/stream/relay/${hostSourceId}?token=bad.tok`);
    expect([401, 403]).toContain(badTokenRes.status);
  });
});
