import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { io as createSocketClient, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SOCKET_EVENTS, type RoomSocketSyncPayload } from '@flickfusion/shared-types';

const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-phase3-api-'));
const mediaDir = path.join(tmpRoot, 'media');
const subtitleDir = path.join(tmpRoot, 'subtitles');
await fs.mkdir(mediaDir, { recursive: true });
await fs.mkdir(subtitleDir, { recursive: true });
await fs.writeFile(path.join(mediaDir, 'party-movie.mp4'), Buffer.from('mock-mp4-video-bytes'));

process.env.MEDIA_STORAGE_PATH = mediaDir;
process.env.SUBTITLE_STORAGE_PATH = subtitleDir;

const hostId = crypto.randomUUID();
const friendId = crypto.randomUUID();
const outsiderId = crypto.randomUUID();

const hostSessionId = crypto.randomUUID();
const friendSessionId = crypto.randomUUID();
const outsiderSessionId = crypto.randomUUID();

const privateMediaId = crypto.randomUUID();
const privateSourceId = crypto.randomUUID();

interface UserRecord {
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
    allowFriendRequests: boolean;
    showOnlineStatus: boolean;
    showWatchHistory: boolean;
  };
}

const now = new Date();
const users: UserRecord[] = [
  {
    id: hostId,
    email: 'host@flickfusion.test',
    username: 'party_host',
    role: 'USER',
    isActive: true,
    deletedAt: null,
    profile: {
      id: crypto.randomUUID(),
      userId: hostId,
      displayName: 'Party Host',
      bio: null,
      avatarUrl: null,
      presenceStatus: 'ONLINE',
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    },
    preferences: { allowFriendRequests: true, showOnlineStatus: true, showWatchHistory: true },
  },
  {
    id: friendId,
    email: 'friend@flickfusion.test',
    username: 'cinema_friend',
    role: 'USER',
    isActive: true,
    deletedAt: null,
    profile: {
      id: crypto.randomUUID(),
      userId: friendId,
      displayName: 'Cinema Friend',
      bio: null,
      avatarUrl: null,
      presenceStatus: 'ONLINE',
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    },
    preferences: { allowFriendRequests: true, showOnlineStatus: true, showWatchHistory: true },
  },
  {
    id: outsiderId,
    email: 'outsider@flickfusion.test',
    username: 'outsider_user',
    role: 'USER',
    isActive: true,
    deletedAt: null,
    profile: {
      id: crypto.randomUUID(),
      userId: outsiderId,
      displayName: 'Outsider',
      bio: null,
      avatarUrl: null,
      presenceStatus: 'OFFLINE',
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    },
    preferences: { allowFriendRequests: true, showOnlineStatus: true, showWatchHistory: false },
  },
];

const sessions = [
  { id: hostSessionId, userId: hostId, revokedAt: null, expiresAt: new Date(Date.now() + 86400000) },
  {
    id: friendSessionId,
    userId: friendId,
    revokedAt: null,
    expiresAt: new Date(Date.now() + 86400000),
  },
  {
    id: outsiderSessionId,
    userId: outsiderId,
    revokedAt: null,
    expiresAt: new Date(Date.now() + 86400000),
  },
];

const mediaRow = {
  id: privateMediaId,
  ownerId: hostId,
  title: 'Private Host Movie',
  description: null,
  mediaType: 'MOVIE' as const,
  thumbnailUrl: null,
  backdropUrl: null,
  durationSec: 600,
  releaseYear: 2025,
  isPrivate: true,
  isSampleDemo: false,
  createdAt: now,
  updatedAt: now,
  metadata: null,
  subtitles: [],
  sources: [
    {
      id: privateSourceId,
      mediaId: privateMediaId,
      hostId: null,
      sourceType: 'UPLOADED' as const,
      filePathOrKey: 'party-movie.mp4',
      hlsManifestPath: null,
      mimeType: 'video/mp4',
      containerFormat: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
      width: 1920,
      height: 1080,
      bitrateKbps: 2500,
      fileSizeBytes: BigInt(2048),
      transcodeStatus: 'READY' as const,
      createdAt: now,
      updatedAt: now,
      host: null,
    },
  ],
};

const friendships: { id: string; userAId: string; userBId: string; createdAt: Date }[] = [];
const friendRequests: {
  id: string;
  senderId: string;
  receiverId: string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
  createdAt: Date;
  updatedAt: Date;
}[] = [];
const blockedUsers: {
  id: string;
  blockerId: string;
  blockedId: string;
  reason: string | null;
  createdAt: Date;
}[] = [];
const reports: { id: string; reporterId: string; targetType: string; targetId: string }[] = [];

const conversations: {
  id: string;
  type: 'DIRECT' | 'GROUP' | 'WATCH_ROOM';
  title: string | null;
  watchRoomId: string | null;
  createdAt: Date;
  updatedAt: Date;
}[] = [];
const conversationMembers: {
  id: string;
  conversationId: string;
  userId: string;
  isAdmin: boolean;
  lastReadAt: Date | null;
  mutedUntil: Date | null;
  joinedAt: Date;
}[] = [];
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
const reactions: {
  id: string;
  messageId: string;
  userId: string;
  emoji: string;
  createdAt: Date;
}[] = [];
const receipts: {
  id: string;
  messageId: string;
  userId: string;
  deliveredAt: Date | null;
  readAt: Date | null;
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
const notifications: { id: string; userId: string }[] = [];

const findUser = (id: string) => users.find((u) => u.id === id) ?? null;

function hydrateMessage(msg: (typeof messages)[0]) {
  return {
    ...msg,
    sender: findUser(msg.senderId)!,
    replyTo: msg.replyToId
      ? (() => {
          const parent = messages.find((m) => m.id === msg.replyToId);
          return parent ? { ...parent, sender: findUser(parent.senderId)! } : null;
        })()
      : null,
    reactions: reactions
      .filter((r) => r.messageId === msg.id)
      .map((r) => ({ ...r, user: { username: findUser(r.userId)!.username } })),
    receipts: receipts.filter((rc) => rc.messageId === msg.id),
  };
}

function hydrateConversation(conv: (typeof conversations)[0]) {
  const convMsgs = messages
    .filter((m) => m.conversationId === conv.id)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return {
    ...conv,
    members: conversationMembers
      .filter((m) => m.conversationId === conv.id)
      .map((m) => ({ ...m, user: findUser(m.userId)! })),
    messages: convMsgs.slice(0, 1).map(hydrateMessage),
    watchRoom: (() => {
      const r = watchRooms.find((w) => w.id === conv.watchRoomId);
      return r
        ? {
            id: r.id,
            hostId: r.hostId,
            participants: roomParticipants.filter((p) => p.roomId === r.id && !p.leftAt),
          }
        : null;
    })(),
  };
}

function hydrateRoom(room: (typeof watchRooms)[0]) {
  const conv = conversations.find((c) => c.watchRoomId === room.id);
  const state = playbackStates.find((s) => s.roomId === room.id) ?? null;
  return {
    ...room,
    media: room.mediaId === privateMediaId ? mediaRow : null,
    participants: roomParticipants
      .filter((p) => p.roomId === room.id)
      .map((p) => ({ ...p, user: findUser(p.userId)! })),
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
  user: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => findUser(where.id)),
    findFirst: vi.fn(async ({ where }: { where: { username?: string } }) => {
      if (where.username) {
        return users.find((u) => u.username === where.username) ?? null;
      }
      return null;
    }),
    findMany: vi.fn(
      async ({
        where,
      }: {
        where?: {
          id?: { not?: string; in?: string[] };
          OR?: Array<{
            username?: { contains: string };
            profile?: { displayName: { contains: string } };
          }>;
        };
      }) => {
        return users.filter((u) => {
          if (where?.id?.not && u.id === where.id.not) return false;
          if (where?.id?.in && !where.id.in.includes(u.id)) return false;
          if (where?.OR) {
            const term =
              where.OR[0]?.username?.contains.toLowerCase() ??
              where.OR[1]?.profile?.displayName.contains.toLowerCase() ??
              '';
            return (
              u.username.toLowerCase().includes(term) ||
              u.profile.displayName.toLowerCase().includes(term)
            );
          }
          return true;
        });
      },
    ),
  },
  userProfile: {
    updateMany: vi.fn(async () => ({ count: 1 })),
  },
  media: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      where.id === privateMediaId ? mediaRow : null,
    ),
  },
  mediaSource: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      where.id === privateSourceId ? { ...mediaRow.sources[0], media: mediaRow } : null,
    ),
  },
  watchHistory: {
    findMany: vi.fn(async () => []),
  },
  friendship: {
    findMany: vi.fn(async ({ where }: { where: { OR: Array<{ userAId?: string; userBId?: string }> } }) => {
      const uid = where.OR[0].userAId!;
      return friendships
        .filter((f) => f.userAId === uid || f.userBId === uid)
        .map((f) => ({ ...f, userA: findUser(f.userAId)!, userB: findUser(f.userBId)! }));
    }),
    findUnique: vi.fn(
      async ({ where }: { where: { userAId_userBId: { userAId: string; userBId: string } } }) =>
        friendships.find(
          (f) =>
            f.userAId === where.userAId_userBId.userAId &&
            f.userBId === where.userAId_userBId.userBId,
        ) ?? null,
    ),
    upsert: vi.fn(
      async ({ create }: { create: { userAId: string; userBId: string } }) => {
        const existing = friendships.find(
          (f) => f.userAId === create.userAId && f.userBId === create.userBId,
        );
        if (existing) return existing;
        const row = { id: crypto.randomUUID(), ...create, createdAt: new Date() };
        friendships.push(row);
        return row;
      },
    ),
    deleteMany: vi.fn(
      async ({ where }: { where: { userAId: string; userBId: string } }) => {
        const before = friendships.length;
        for (let i = friendships.length - 1; i >= 0; i--) {
          if (
            friendships[i].userAId === where.userAId &&
            friendships[i].userBId === where.userBId
          ) {
            friendships.splice(i, 1);
          }
        }
        return { count: before - friendships.length };
      },
    ),
  },
  friendRequest: {
    findMany: vi.fn(async ({ where }: { where: { senderId?: string; receiverId?: string; status?: string } }) => {
      return friendRequests
        .filter((r) => {
          if (where.status && r.status !== where.status) return false;
          if (where.senderId && r.senderId !== where.senderId) return false;
          if (where.receiverId && r.receiverId !== where.receiverId) return false;
          return true;
        })
        .map((r) => ({ ...r, sender: findUser(r.senderId)!, receiver: findUser(r.receiverId)! }));
    }),
    findFirst: vi.fn(
      async ({ where }: { where: { senderId: string; receiverId: string; status: string } }) =>
        friendRequests.find(
          (r) =>
            r.senderId === where.senderId &&
            r.receiverId === where.receiverId &&
            r.status === where.status,
        ) ?? null,
    ),
    findUnique: vi.fn(
      async ({
        where,
      }: {
        where: { id?: string; senderId_receiverId?: { senderId: string; receiverId: string } };
      }) => {
        const row = where.id
          ? friendRequests.find((r) => r.id === where.id)
          : friendRequests.find(
              (r) =>
                r.senderId === where.senderId_receiverId?.senderId &&
                r.receiverId === where.senderId_receiverId?.receiverId,
            );
        return row ? { ...row, sender: findUser(row.senderId)!, receiver: findUser(row.receiverId)! } : null;
      },
    ),
    create: vi.fn(
      async ({
        data,
      }: {
        data: { senderId: string; receiverId: string; status: 'PENDING' };
      }) => {
        const row = {
          id: crypto.randomUUID(),
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        friendRequests.push(row);
        return { ...row, sender: findUser(row.senderId)!, receiver: findUser(row.receiverId)! };
      },
    ),
    update: vi.fn(
      async ({ where, data }: { where: { id: string }; data: { status: 'ACCEPTED' | 'REJECTED' } }) => {
        const row = friendRequests.find((r) => r.id === where.id)!;
        row.status = data.status;
        row.updatedAt = new Date();
        return { ...row, sender: findUser(row.senderId)!, receiver: findUser(row.receiverId)! };
      },
    ),
    deleteMany: vi.fn(async () => ({ count: 0 })),
  },
  blockedUser: {
    findFirst: vi.fn(
      async ({ where }: { where: { OR: Array<{ blockerId: string; blockedId: string }> } }) =>
        blockedUsers.find((b) =>
          where.OR.some((pair) => pair.blockerId === b.blockerId && pair.blockedId === b.blockedId),
        ) ?? null,
    ),
    findMany: vi.fn(async ({ where }: { where: { blockerId?: string } }) =>
      blockedUsers
        .filter((b) => !where.blockerId || b.blockerId === where.blockerId)
        .map((b) => ({ ...b, blocked: findUser(b.blockedId)! })),
    ),
    upsert: vi.fn(
      async ({ create }: { create: { blockerId: string; blockedId: string; reason: string | null } }) => {
        const row = { id: crypto.randomUUID(), ...create, createdAt: new Date() };
        blockedUsers.push(row);
        return { ...row, blocked: findUser(row.blockedId)! };
      },
    ),
    deleteMany: vi.fn(async ({ where }: { where: { blockerId: string; blockedId: string } }) => {
      const before = blockedUsers.length;
      for (let i = blockedUsers.length - 1; i >= 0; i--) {
        if (
          blockedUsers[i].blockerId === where.blockerId &&
          blockedUsers[i].blockedId === where.blockedId
        ) {
          blockedUsers.splice(i, 1);
        }
      }
      return { count: before - blockedUsers.length };
    }),
  },
  report: {
    create: vi.fn(async ({ data }: { data: { reporterId: string; targetType: string; targetId: string } }) => {
      const row = { id: crypto.randomUUID(), ...data };
      reports.push(row);
      return row;
    }),
  },
  conversation: {
    findMany: vi.fn(async ({ where }: { where: { members: { some: { userId: string } } } }) => {
      const uid = where.members.some.userId;
      return conversations
        .filter(
          (c) =>
            (c.type === 'DIRECT' || c.type === 'GROUP') &&
            conversationMembers.some((m) => m.conversationId === c.id && m.userId === uid),
        )
        .map(hydrateConversation);
    }),
    findFirst: vi.fn(async ({ where }: { where: { AND: Array<{ members: { some: { userId: string } } }> } }) => {
      const u1 = where.AND[0].members.some.userId;
      const u2 = where.AND[1].members.some.userId;
      const found = conversations.find(
        (c) =>
          c.type === 'DIRECT' &&
          conversationMembers.some((m) => m.conversationId === c.id && m.userId === u1) &&
          conversationMembers.some((m) => m.conversationId === c.id && m.userId === u2),
      );
      return found ? hydrateConversation(found) : null;
    }),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const found = conversations.find((c) => c.id === where.id);
      return found ? hydrateConversation(found) : null;
    }),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const found = conversations.find((c) => c.id === where.id)!;
      return hydrateConversation(found);
    }),
    create: vi.fn(
      async ({
        data,
      }: {
        data: {
          type: 'DIRECT' | 'GROUP' | 'WATCH_ROOM';
          title?: string | null;
          watchRoomId?: string | null;
          members: { create: Array<{ userId: string; isAdmin?: boolean; lastReadAt?: Date }> };
        };
      }) => {
        const conv = {
          id: crypto.randomUUID(),
          type: data.type,
          title: data.title ?? null,
          watchRoomId: data.watchRoomId ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        conversations.push(conv);
        for (const m of data.members.create) {
          conversationMembers.push({
            id: crypto.randomUUID(),
            conversationId: conv.id,
            userId: m.userId,
            isAdmin: Boolean(m.isAdmin),
            lastReadAt: m.lastReadAt ?? null,
            mutedUntil: null,
            joinedAt: new Date(),
          });
        }
        return hydrateConversation(conv);
      },
    ),
    update: vi.fn(async ({ where }: { where: { id: string } }) => {
      const conv = conversations.find((c) => c.id === where.id)!;
      conv.updatedAt = new Date();
      return conv;
    }),
  },
  conversationMember: {
    upsert: vi.fn(
      async ({
        where,
        create,
      }: {
        where: { conversationId_userId: { conversationId: string; userId: string } };
        create: { conversationId: string; userId: string; isAdmin: boolean };
      }) => {
        const existing = conversationMembers.find(
          (m) =>
            m.conversationId === where.conversationId_userId.conversationId &&
            m.userId === where.conversationId_userId.userId,
        );
        if (existing) return existing;
        const row = {
          id: crypto.randomUUID(),
          ...create,
          lastReadAt: null,
          mutedUntil: null,
          joinedAt: new Date(),
        };
        conversationMembers.push(row);
        return row;
      },
    ),
    updateMany: vi.fn(async () => ({ count: 1 })),
    deleteMany: vi.fn(async () => ({ count: 0 })),
  },
  message: {
    count: vi.fn(
      async ({ where }: { where: { conversationId: string; senderId?: { not?: string } } }) =>
        messages.filter(
          (m) =>
            m.conversationId === where.conversationId &&
            m.deletedAt === null &&
            (!where.senderId?.not || m.senderId !== where.senderId.not),
        ).length,
    ),
    findMany: vi.fn(
      async ({
        where,
        take,
      }: {
        where: { conversationId: string; content?: { contains: string } };
        take?: number;
      }) => {
        let list = messages.filter((m) => m.conversationId === where.conversationId);
        if (where.content?.contains) {
          const q = where.content.contains.toLowerCase();
          list = list.filter((m) => m.content.toLowerCase().includes(q) && !m.deletedAt);
        }
        list = [...list].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return (take ? list.slice(0, take) : list).map(hydrateMessage);
      },
    ),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const m = messages.find((row) => row.id === where.id);
      return m ? hydrateMessage(m) : null;
    }),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const m = messages.find((row) => row.id === where.id)!;
      return hydrateMessage(m);
    }),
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
          receipts: { create: Array<{ userId: string; deliveredAt: Date; readAt?: Date }> };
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
        for (const r of data.receipts.create) {
          receipts.push({
            id: crypto.randomUUID(),
            messageId: msg.id,
            userId: r.userId,
            deliveredAt: r.deliveredAt,
            readAt: r.readAt ?? null,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        }
        return hydrateMessage(msg);
      },
    ),
    update: vi.fn(
      async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { content?: string; editedAt?: Date; deletedAt?: Date };
      }) => {
        const m = messages.find((row) => row.id === where.id)!;
        Object.assign(m, data);
        return hydrateMessage(m);
      },
    ),
  },
  messageReaction: {
    findUnique: vi.fn(
      async ({
        where,
      }: {
        where: { messageId_userId_emoji: { messageId: string; userId: string; emoji: string } };
      }) =>
        reactions.find(
          (r) =>
            r.messageId === where.messageId_userId_emoji.messageId &&
            r.userId === where.messageId_userId_emoji.userId &&
            r.emoji === where.messageId_userId_emoji.emoji,
        ) ?? null,
    ),
    create: vi.fn(async ({ data }: { data: { messageId: string; userId: string; emoji: string } }) => {
      const row = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
      reactions.push(row);
      return row;
    }),
    delete: vi.fn(async ({ where }: { where: { id: string } }) => {
      const idx = reactions.findIndex((r) => r.id === where.id);
      if (idx >= 0) reactions.splice(idx, 1);
      return {};
    }),
  },
  messageReceipt: {
    updateMany: vi.fn(async () => ({ count: 1 })),
  },
  watchRoom: {
    findMany: vi.fn(async () => watchRooms.filter((r) => r.status !== 'ENDED').map(hydrateRoom)),
    findUnique: vi.fn(
      async ({
        where,
        include,
      }: {
        where: { id?: string; inviteCode?: string };
        include?: { participants?: { where?: { userId?: string; leftAt?: null } } };
      }) => {
        const room = where.id
          ? watchRooms.find((r) => r.id === where.id)
          : watchRooms.find((r) => r.inviteCode === where.inviteCode);
        if (!room) return null;
        const hydrated = hydrateRoom(room);
        const filterUid = include?.participants?.where?.userId;
        if (filterUid) {
          hydrated.participants = hydrated.participants.filter(
            (p) => p.userId === filterUid && p.leftAt === null,
          );
        }
        return hydrated;
      },
    ),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) =>
      hydrateRoom(watchRooms.find((r) => r.id === where.id)!),
    ),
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
          status: 'ACTIVE';
          inviteCode: string;
          passwordHash: string | null;
          maxParticipants: number;
          participants: { create: { userId: string; role: 'HOST' } };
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
          conversation: {
            create: {
              type: 'WATCH_ROOM';
              title: string;
              members: { create: { userId: string; isAdmin: boolean; lastReadAt: Date } };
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
          scheduledFor: null,
          endedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        watchRooms.push(room);
        roomParticipants.push({
          id: crypto.randomUUID(),
          roomId,
          userId: data.participants.create.userId,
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
      Object.assign(room, data);
      return room;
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
        update: { leftAt: null; role: 'HOST' | 'PARTICIPANT' };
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
    update: vi.fn(
      async ({
        where,
        data,
      }: {
        where: { roomId_userId: { roomId: string; userId: string } };
        data: Record<string, unknown>;
      }) => {
        const row = roomParticipants.find(
          (p) =>
            p.roomId === where.roomId_userId.roomId && p.userId === where.roomId_userId.userId,
        )!;
        Object.assign(row, data);
        return row;
      },
    ),
    updateMany: vi.fn(async () => ({ count: 1 })),
  },
  roomInvitation: {
    findFirst: vi.fn(async ({ where }: { where: { roomId: string; inviteeId: string } }) =>
      roomInvitations.find(
        (i) => i.roomId === where.roomId && i.inviteeId === where.inviteeId,
      ) ?? null,
    ),
    findMany: vi.fn(async () => []),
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
    updateMany: vi.fn(async () => ({ count: 0 })),
  },
  roomPlaybackState: {
    findUnique: vi.fn(async ({ where }: { where: { roomId: string } }) =>
      playbackStates.find((s) => s.roomId === where.roomId) ?? null,
    ),
    upsert: vi.fn(
      async ({
        where,
        update,
      }: {
        where: { roomId: string };
        update: Record<string, unknown>;
      }) => {
        const row = playbackStates.find((s) => s.roomId === where.roomId)!;
        Object.assign(row, update, { updatedAt: new Date() });
        return row;
      },
    ),
    updateMany: vi.fn(async () => ({ count: 1 })),
  },
  notification: {
    create: vi.fn(async ({ data }: { data: { userId: string } }) => {
      const row = { id: crypto.randomUUID(), userId: data.userId };
      notifications.push(row);
      return row;
    }),
  },
};

vi.mock('../lib/prisma.js', () => ({
  prisma: mockPrisma,
}));

const { signAccessToken } = await import('../lib/crypto.js');
const { createApp } = await import('../app.js');
const { attachSocketServer } = await import('../realtime/socketServer.js');

describe('FlickFusion Phase 3 Watch Parties, Friends & Real-Time Messaging', () => {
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

  it('supports friend requests, direct messaging, and blocks unauthorized access', async () => {
    const searchRes = await request(app)
      .get('/api/friends/search?q=cinema')
      .set('Authorization', `Bearer ${hostJwt}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.users.some((u: { id: string }) => u.id === friendId)).toBe(true);

    const reqRes = await request(app)
      .post('/api/friends/requests')
      .set('Authorization', `Bearer ${hostJwt}`)
      .send({ targetUserId: friendId });
    expect(reqRes.status).toBe(201);
    const requestId = reqRes.body.data.request.id;

    const acceptRes = await request(app)
      .post(`/api/friends/requests/${requestId}/accept`)
      .set('Authorization', `Bearer ${friendJwt}`);
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.accepted).toBe(true);

    const convRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${hostJwt}`)
      .send({ recipientUserId: friendId });
    expect(convRes.status).toBe(201);
    const convId = convRes.body.data.conversation.id;

    // Member IDs must represent user IDs so clients resolve the peer display name correctly
    const members = convRes.body.data.conversation.members as Array<{ id: string; userId: string }>;
    expect(members.some((m) => m.id === friendId && m.userId === friendId)).toBe(true);
    expect(members.some((m) => m.id === hostId && m.userId === hostId)).toBe(true);

    // Connect friendSocket without explicit chat:join; user:<id> room still delivers direct messages
    const friendChatSocket = createSocketClient(baseUrl, {
      auth: { token: friendJwt },
      transports: ['polling', 'websocket'],
    });
    openSockets.push(friendChatSocket);
    await new Promise<void>((resolve) => friendChatSocket.on('connect', () => resolve()));
    const incomingPromise = new Promise<{ id: string; content: string }>((resolve) => {
      friendChatSocket.once(SOCKET_EVENTS.CHAT_MESSAGE, (m: { id: string; content: string }) =>
        resolve(m),
      );
    });

    const msgRes = await request(app)
      .post(`/api/messages/conversation/${convId}`)
      .set('Authorization', `Bearer ${hostJwt}`)
      .send({ type: 'TEXT', content: 'Ready for movie night!' });
    expect(msgRes.status).toBe(201);

    const incomingMsg = await incomingPromise;
    expect(incomingMsg.id).toBe(msgRes.body.data.message.id);
    expect(incomingMsg.content).toBe('Ready for movie night!');
    friendChatSocket.disconnect();

    // Outsider cannot read or post to conversation
    const outsiderRead = await request(app)
      .get(`/api/messages/conversation/${convId}`)
      .set('Authorization', `Bearer ${outsiderJwt}`);
    expect(outsiderRead.status).toBe(403);

    const outsiderSend = await request(app)
      .post(`/api/messages/conversation/${convId}`)
      .set('Authorization', `Bearer ${outsiderJwt}`)
      .send({ type: 'TEXT', content: 'Intruder' });
    expect(outsiderSend.status).toBe(403);
  });

  it('synchronizes watch party playback across two Socket.IO clients and enforces host/room authorization', async () => {
    const createRes = await request(app)
      .post('/api/rooms')
      .set('Authorization', `Bearer ${hostJwt}`)
      .send({
        name: 'Private Sci-Fi Screening',
        visibility: 'PRIVATE',
        mediaId: privateMediaId,
        password: 'PopcornPass99',
        maxParticipants: 8,
      });
    expect(createRes.status).toBe(201);
    const room = createRes.body.data.room;

    // Outsider cannot view private room or get stream access
    const outsiderRoomRes = await request(app)
      .get(`/api/rooms/${room.id}`)
      .set('Authorization', `Bearer ${outsiderJwt}`);
    expect(outsiderRoomRes.status).toBe(403);

    const outsiderStreamRes = await request(app)
      .get(`/api/rooms/${room.id}/stream`)
      .set('Authorization', `Bearer ${outsiderJwt}`);
    expect(outsiderStreamRes.status).toBe(403);

    // Wrong password rejected
    const wrongPassRes = await request(app)
      .post('/api/rooms/join-by-code')
      .set('Authorization', `Bearer ${friendJwt}`)
      .send({ inviteCode: room.inviteCode, password: 'WrongPassword' });
    expect(wrongPassRes.status).toBe(401);

    // Correct invite code + password lets friend join and obtain signed room stream URL
    const joinRes = await request(app)
      .post('/api/rooms/join-by-code')
      .set('Authorization', `Bearer ${friendJwt}`)
      .send({ inviteCode: room.inviteCode, password: 'PopcornPass99' });
    expect(joinRes.status).toBe(200);

    const friendStreamRes = await request(app)
      .get(`/api/rooms/${room.id}/stream`)
      .set('Authorization', `Bearer ${friendJwt}`);
    expect(friendStreamRes.status).toBe(200);
    expect(friendStreamRes.body.data.streamUrl).toContain('/api/stream/file/');

    // Room-scoped stream token allows participant to actually stream host's private file
    const friendFileRes = await request(app).get(friendStreamRes.body.data.streamUrl);
    expect(friendFileRes.status).toBe(200);
    expect(Buffer.from(friendFileRes.body).toString('utf8')).toBe('mock-mp4-video-bytes');

    // Without room access, friend cannot stream host's private media directly
    const directStreamRes = await request(app)
      .get(`/api/stream/${privateMediaId}/access`)
      .set('Authorization', `Bearer ${friendJwt}`);
    expect(directStreamRes.status).toBe(403);

    // Unauthenticated Socket.IO connection must fail
    await expect(
      new Promise<void>((resolve, reject) => {
        const unauth = createSocketClient(baseUrl, { transports: ['websocket'] });
        unauth.on('connect', () => {
          unauth.disconnect();
          reject(new Error('Unauthenticated socket should not connect'));
        });
        unauth.on('connect_error', () => {
          unauth.disconnect();
          resolve();
        });
      }),
    ).resolves.toBeUndefined();

    // Connect hostSocket and friendSocket
    const hostSocket = createSocketClient(baseUrl, {
      auth: { token: hostJwt },
      transports: ['websocket'],
    });
    const friendSocket = createSocketClient(baseUrl, {
      auth: { token: friendJwt },
      transports: ['websocket'],
    });
    openSockets.push(hostSocket, friendSocket);

    await Promise.all([
      new Promise<void>((resolve) => hostSocket.on('connect', () => resolve())),
      new Promise<void>((resolve) => friendSocket.on('connect', () => resolve())),
    ]);

    await new Promise<void>((resolve) => {
      hostSocket.emit(SOCKET_EVENTS.ROOM_JOIN, { roomId: room.id }, () => resolve());
    });
    await new Promise<void>((resolve) => {
      friendSocket.emit(SOCKET_EVENTS.ROOM_JOIN, { roomId: room.id }, () => resolve());
    });

    // Non-host cannot emit video:play
    const nonHostAck = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
      friendSocket.emit(
        SOCKET_EVENTS.VIDEO_PLAY,
        { roomId: room.id, positionSec: 50 },
        (res: { ok: boolean; error?: string }) => resolve(res),
      );
    });
    expect(nonHostAck.ok).toBe(false);

    // Host emits play -> friend receives synchronized video:sync
    const syncedPlay = new Promise<RoomSocketSyncPayload>((resolve) => {
      friendSocket.once(SOCKET_EVENTS.VIDEO_SYNC, (p: RoomSocketSyncPayload) => resolve(p));
    });
    hostSocket.emit(SOCKET_EVENTS.VIDEO_PLAY, {
      roomId: room.id,
      positionSec: 120,
      eventId: 'evt-play-1',
    });
    const playPayload = await syncedPlay;
    expect(playPayload.isPlaying).toBe(true);
    expect(playPayload.positionSec).toBe(120);

    // Duplicate eventId does not double-advance sequence
    const dupAck = await new Promise<{ ok: boolean; data: RoomSocketSyncPayload }>((resolve) => {
      hostSocket.emit(
        SOCKET_EVENTS.VIDEO_PLAY,
        { roomId: room.id, positionSec: 120, eventId: 'evt-play-1' },
        (res: { ok: boolean; data: RoomSocketSyncPayload }) => resolve(res),
      );
    });
    expect(dupAck.data.sequence).toBe(playPayload.sequence);

    // Host seeks to 240s -> synchronized across clients
    const syncedSeek = new Promise<RoomSocketSyncPayload>((resolve) => {
      friendSocket.once(SOCKET_EVENTS.VIDEO_SYNC, (p: RoomSocketSyncPayload) => resolve(p));
    });
    hostSocket.emit(SOCKET_EVENTS.VIDEO_SEEK, {
      roomId: room.id,
      positionSec: 240,
      eventId: 'evt-seek-2',
    });
    const seekPayload = await syncedSeek;
    expect(seekPayload.positionSec).toBe(240);

    // Real-time room chat message delivered over Socket.IO
    const receivedChat = new Promise<{ content: string }>((resolve) => {
      friendSocket.once(SOCKET_EVENTS.CHAT_MESSAGE, (m: { content: string }) => resolve(m));
    });
    hostSocket.emit(SOCKET_EVENTS.CHAT_MESSAGE, {
      conversationId: room.conversationId,
      type: 'TEXT',
      content: 'Synced up at 4 minutes!',
    });
    const chatPayload = await receivedChat;
    expect(chatPayload.content).toBe('Synced up at 4 minutes!');

    // Reconnection / late joiner recovers playback position at 240s
    const lateSocket = createSocketClient(baseUrl, {
      auth: { token: friendJwt },
      transports: ['websocket'],
    });
    openSockets.push(lateSocket);
    await new Promise<void>((resolve) => lateSocket.on('connect', () => resolve()));
    const recoveredState = new Promise<{ playbackState: { positionSec: number } }>((resolve) => {
      lateSocket.once(SOCKET_EVENTS.ROOM_STATE, (state: { playbackState: { positionSec: number } }) =>
        resolve(state),
      );
    });
    lateSocket.emit(SOCKET_EVENTS.ROOM_JOIN, { roomId: room.id });
    const statePayload = await recoveredState;
    expect(statePayload.playbackState.positionSec).toBeGreaterThanOrEqual(240);

    // When all active participants leave, the room automatically ends and disappears from active listings
    const lobbyClosedPromise = new Promise<{ roomId: string }>((resolve) => {
      friendSocket.once(SOCKET_EVENTS.ROOM_CLOSED, (payload: { roomId: string }) => resolve(payload));
    });
    const friendLeaveRes = await request(app)
      .post(`/api/rooms/${room.id}/leave`)
      .set('Authorization', `Bearer ${friendJwt}`);
    expect(friendLeaveRes.status).toBe(200);

    const hostLeaveRes = await request(app)
      .post(`/api/rooms/${room.id}/leave`)
      .set('Authorization', `Bearer ${hostJwt}`);
    expect(hostLeaveRes.status).toBe(200);

    const closedEvt = await lobbyClosedPromise;
    expect(closedEvt.roomId).toBe(room.id);

    const listAfterRes = await request(app)
      .get('/api/rooms')
      .set('Authorization', `Bearer ${hostJwt}`);
    expect(listAfterRes.status).toBe(200);
    expect(listAfterRes.body.data.rooms.some((r: { id: string }) => r.id === room.id)).toBe(false);
  });
});
