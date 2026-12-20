import crypto from 'node:crypto';
import {
  SOCKET_EVENTS,
  type RoomPlaybackStateDto,
  type WatchRoomDto,
} from '@flickfusion/shared-types';
import type { CreateWatchRoomInput, JoinWatchRoomInput } from '@flickfusion/validation';
import { hashPassword, verifyPassword } from '../../lib/crypto.js';
import {
  toRoomInvitationDto,
  toRoomPlaybackStateDto,
  toWatchRoomDto,
} from '../../lib/dto.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { clearRoomRuntimeCache, setRoomRuntimeCache } from '../../lib/redis.js';
import { compactUserInclude, isBlockedBetween } from '../../lib/socialGuards.js';
import { emitToRoom, emitToUser } from '../../realtime/hub.js';
import { notifyUser } from '../notifications/notifications.service.js';
import { getStreamAccessForMedia } from '../stream/stream.service.js';

const sentReminderKeys = new Set<string>();

export const roomInclude = {
  media: {
    include: {
      metadata: true,
      sources: { include: { host: true } },
      subtitles: true,
    },
  },
  participants: {
    include: { user: { include: compactUserInclude } },
    orderBy: { joinedAt: 'asc' as const },
  },
  playbackState: true,
  conversation: { select: { id: true } },
} as const;

function generateRoomInviteCode(): string {
  const token = crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase();
  return `FFP-${token}`;
}

export async function listRoomsForUser(userId: string): Promise<WatchRoomDto[]> {
  const rows = await prisma.watchRoom.findMany({
    where: {
      status: { in: ['ACTIVE', 'SCHEDULED'] },
      OR: [
        { visibility: 'PUBLIC' },
        { hostId: userId },
        { participants: { some: { userId, leftAt: null } } },
        { invitations: { some: { inviteeId: userId, status: 'PENDING' } } },
      ],
    },
    include: roomInclude,
    orderBy: { updatedAt: 'desc' },
    take: 40,
  });
  return rows.map(toWatchRoomDto);
}

export async function getWatchRoomById(roomId: string, userId: string): Promise<WatchRoomDto> {
  const room = await prisma.watchRoom.findUnique({
    where: { id: roomId },
    include: roomInclude,
  });
  if (!room) {
    throw new NotFoundError('Watch party room not found');
  }

  const isActiveParticipant = room.participants.some((p) => p.userId === userId && p.leftAt === null);
  const isHost = room.hostId === userId;
  if (room.visibility === 'PRIVATE' && !isHost && !isActiveParticipant) {
    const invited = await prisma.roomInvitation.findFirst({
      where: { roomId, inviteeId: userId, status: { in: ['PENDING', 'ACCEPTED'] } },
      select: { id: true },
    });
    if (!invited) {
      throw new ForbiddenError('You do not have access to this private watch party');
    }
  }

  return toWatchRoomDto(room);
}

export async function lookupRoomByInviteCode(inviteCode: string): Promise<WatchRoomDto> {
  const normalized = inviteCode.trim().toUpperCase();
  const room = await prisma.watchRoom.findUnique({
    where: { inviteCode: normalized },
    include: roomInclude,
  });
  if (!room || room.status === 'ENDED') {
    throw new NotFoundError('No active watch party found for that invite code');
  }
  return toWatchRoomDto(room);
}

export async function listPublicRooms(): Promise<WatchRoomDto[]> {
  const rows = await prisma.watchRoom.findMany({
    where: {
      visibility: 'PUBLIC',
      status: { in: ['ACTIVE', 'SCHEDULED'] },
    },
    include: roomInclude,
    orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
    take: 40,
  });
  return rows.map(toWatchRoomDto);
}

export async function listUpcomingScheduledRooms(userId: string): Promise<WatchRoomDto[]> {
  const rows = await prisma.watchRoom.findMany({
    where: {
      status: 'SCHEDULED',
      OR: [
        { visibility: 'PUBLIC' },
        { hostId: userId },
        { participants: { some: { userId, leftAt: null } } },
        { invitations: { some: { inviteeId: userId, status: { in: ['PENDING', 'ACCEPTED'] } } } },
      ],
    },
    include: roomInclude,
    orderBy: [{ scheduledFor: 'asc' }, { createdAt: 'desc' }],
    take: 30,
  });
  return rows.map(toWatchRoomDto);
}

export async function createWatchRoom(
  hostId: string,
  input: CreateWatchRoomInput,
): Promise<WatchRoomDto> {
  if (input.mediaId) {
    const media = await prisma.media.findUnique({
      where: { id: input.mediaId },
      select: { id: true, ownerId: true, isPrivate: true },
    });
    if (!media) throw new NotFoundError('Selected media item was not found');
    if (media.ownerId !== hostId && media.isPrivate) {
      throw new ForbiddenError('Cannot host a watch party with another user’s private video');
    }
  }

  const parsedScheduled = input.scheduledFor ? new Date(input.scheduledFor) : null;
  if (parsedScheduled && Number.isNaN(parsedScheduled.getTime())) {
    throw new BadRequestError('Invalid scheduledFor timestamp', 'INVALID_SCHEDULE');
  }
  const isScheduled = Boolean(parsedScheduled && parsedScheduled.getTime() > Date.now() + 60_000);

  const passwordHash = input.password ? await hashPassword(input.password) : null;
  const inviteCode = generateRoomInviteCode();
  const nowMs = BigInt(Date.now());

  const created = await prisma.$transaction(async (tx) => {
    const room = await tx.watchRoom.create({
      data: {
        hostId,
        mediaId: input.mediaId ?? null,
        name: input.name,
        description: input.description ?? null,
        visibility: input.visibility,
        status: isScheduled ? 'SCHEDULED' : 'ACTIVE',
        scheduledFor: isScheduled ? parsedScheduled : null,
        inviteCode,
        passwordHash,
        maxParticipants: input.maxParticipants,
        participants: {
          create: {
            userId: hostId,
            role: 'HOST',
          },
        },
        playbackState: {
          create: {
            isPlaying: false,
            positionSec: 0,
            playbackRate: 1,
            sequence: 1,
            updatedById: hostId,
            serverTimeMs: nowMs,
          },
        },
        conversation: {
          create: {
            type: 'WATCH_ROOM',
            title: input.name,
            members: {
              create: {
                userId: hostId,
                isAdmin: true,
                lastReadAt: new Date(),
              },
            },
          },
        },
      },
      include: roomInclude,
    });
    return room;
  });

  const dto = toWatchRoomDto(created);
  if (dto.playbackState) {
    await setRoomRuntimeCache(dto.id, {
      ...dto.playbackState,
      mediaId: dto.mediaId,
    });
  }
  return dto;
}

export async function joinWatchRoom(
  roomId: string,
  userId: string,
  input: JoinWatchRoomInput = {},
): Promise<WatchRoomDto> {
  const room = await prisma.watchRoom.findUnique({
    where: { id: roomId },
    include: roomInclude,
  });
  if (!room) {
    throw new NotFoundError('Watch party room not found');
  }
  if (room.status === 'ENDED') {
    throw new BadRequestError('This watch party has already ended', 'ROOM_ENDED');
  }

  if (await isBlockedBetween(room.hostId, userId)) {
    throw new ForbiddenError('Cannot join this watch party due to block settings');
  }

  const existingParticipant = room.participants.find((p) => p.userId === userId);
  const alreadyActive = Boolean(existingParticipant && existingParticipant.leftAt === null);

  if (room.visibility === 'PRIVATE' && room.hostId !== userId && !alreadyActive) {
    const codeMatches =
      input.inviteCode && input.inviteCode.trim().toUpperCase() === room.inviteCode.toUpperCase();
    const invitation = await prisma.roomInvitation.findFirst({
      where: { roomId, inviteeId: userId, status: { in: ['PENDING', 'ACCEPTED'] } },
    });
    if (!codeMatches && !invitation) {
      throw new ForbiddenError('An invitation link or room code is required for private rooms');
    }
  }

  if (room.passwordHash && room.hostId !== userId && !alreadyActive) {
    if (!input.password) {
      throw new UnauthorizedError('Room password is required', 'ROOM_PASSWORD_REQUIRED');
    }
    const ok = await verifyPassword(room.passwordHash, input.password);
    if (!ok) {
      throw new UnauthorizedError('Incorrect room password', 'INVALID_ROOM_PASSWORD');
    }
  }

  const activeCount = room.participants.filter((p) => p.leftAt === null).length;
  if (!alreadyActive && activeCount >= room.maxParticipants) {
    throw new BadRequestError('This watch party room has reached maximum capacity', 'ROOM_FULL');
  }

  const role = room.hostId === userId ? 'HOST' : 'PARTICIPANT';

  await prisma.$transaction(async (tx) => {
    await tx.roomParticipant.upsert({
      where: { roomId_userId: { roomId, userId } },
      update: { leftAt: null, role },
      create: { roomId, userId, role },
    });

    if (room.conversation?.id) {
      await tx.conversationMember.upsert({
        where: { conversationId_userId: { conversationId: room.conversation.id, userId } },
        update: {},
        create: {
          conversationId: room.conversation.id,
          userId,
          isAdmin: room.hostId === userId,
          lastReadAt: new Date(),
        },
      });
    }

    await tx.roomInvitation.updateMany({
      where: { roomId, inviteeId: userId, status: 'PENDING' },
      data: { status: 'ACCEPTED' },
    });
  });

  const updated = await prisma.watchRoom.findUniqueOrThrow({
    where: { id: roomId },
    include: roomInclude,
  });

  const dto = toWatchRoomDto(updated);
  const joinedUser = dto.participants.find((p) => p.userId === userId);
  if (joinedUser) {
    emitToRoom(roomId, SOCKET_EVENTS.ROOM_PARTICIPANT_JOINED, {
      roomId,
      participant: joinedUser,
      participants: dto.participants,
    });
  }
  emitToRoom(roomId, SOCKET_EVENTS.ROOM_UPDATED, { room: dto });
  return dto;
}

export async function joinWatchRoomByCode(
  inviteCode: string,
  userId: string,
  password?: string,
): Promise<WatchRoomDto> {
  const room = await lookupRoomByInviteCode(inviteCode);
  return joinWatchRoom(room.id, userId, { inviteCode, password });
}

export async function leaveWatchRoom(roomId: string, userId: string) {
  const existing = await prisma.roomParticipant.findUnique({
    where: { roomId_userId: { roomId, userId } },
  });
  if (!existing || existing.leftAt !== null) {
    return { left: true };
  }

  await prisma.roomParticipant.update({
    where: { roomId_userId: { roomId, userId } },
    data: { leftAt: new Date() },
  });

  const updated = await prisma.watchRoom.findUnique({
    where: { id: roomId },
    include: roomInclude,
  });
  if (updated) {
    const remainingActive = updated.participants.filter((p) => p.leftAt === null);
    if (remainingActive.length === 0 && updated.status !== 'ENDED') {
      const now = new Date();
      await prisma.$transaction([
        prisma.watchRoom.update({
          where: { id: roomId },
          data: { status: 'ENDED', endedAt: now },
        }),
        prisma.roomPlaybackState.updateMany({
          where: { roomId },
          data: { isPlaying: false, serverTimeMs: BigInt(Date.now()) },
        }),
      ]);
      await clearRoomRuntimeCache(roomId);
      emitToRoom(roomId, SOCKET_EVENTS.ROOM_CLOSED, { roomId, closedBy: userId });
      for (const p of updated.participants) {
        emitToUser(p.userId, SOCKET_EVENTS.ROOM_CLOSED, { roomId, closedBy: userId });
      }
      return { left: true, closed: true };
    }

    const dto = toWatchRoomDto(updated);
    emitToRoom(roomId, SOCKET_EVENTS.ROOM_PARTICIPANT_LEFT, {
      roomId,
      userId,
      participants: dto.participants,
    });
    emitToRoom(roomId, SOCKET_EVENTS.ROOM_UPDATED, { room: dto });
    for (const p of updated.participants) {
      emitToUser(p.userId, SOCKET_EVENTS.ROOM_UPDATED, { room: dto });
    }
  }
  return { left: true };
}

export async function closeWatchRoom(roomId: string, userId: string) {
  const room = await prisma.watchRoom.findUnique({
    where: { id: roomId },
    include: {
      participants: { select: { userId: true } },
    },
  });
  if (!room) throw new NotFoundError('Watch party room not found');
  if (room.hostId !== userId) {
    throw new ForbiddenError('Only the host can close the watch party');
  }

  const now = new Date();
  await prisma.$transaction([
    prisma.watchRoom.update({
      where: { id: roomId },
      data: { status: 'ENDED', endedAt: now },
    }),
    prisma.roomParticipant.updateMany({
      where: { roomId, leftAt: null },
      data: { leftAt: now },
    }),
    prisma.roomPlaybackState.updateMany({
      where: { roomId },
      data: { isPlaying: false, serverTimeMs: BigInt(Date.now()) },
    }),
  ]);

  await clearRoomRuntimeCache(roomId);
  const closedPayload = { roomId, closedBy: userId };
  emitToRoom(roomId, SOCKET_EVENTS.ROOM_CLOSED, closedPayload);
  const targetUserIds = new Set<string>([room.hostId, ...room.participants.map((p) => p.userId)]);
  for (const uid of targetUserIds) {
    emitToUser(uid, SOCKET_EVENTS.ROOM_CLOSED, closedPayload);
  }
  return { closed: true };
}

export async function updateRoomMedia(roomId: string, userId: string, mediaId: string) {
  const room = await prisma.watchRoom.findUnique({
    where: { id: roomId },
    include: { playbackState: true },
  });
  if (!room) throw new NotFoundError('Watch party room not found');
  if (room.hostId !== userId) {
    throw new ForbiddenError('Only the room host can change the video');
  }

  const media = await prisma.media.findUnique({
    where: { id: mediaId },
    select: { id: true, ownerId: true, isPrivate: true },
  });
  if (!media) throw new NotFoundError('Media item not found');
  if (media.ownerId !== userId && media.isPrivate) {
    throw new ForbiddenError('You cannot select another user’s private media');
  }

  const nextSeq = (room.playbackState?.sequence ?? 0) + 1;
  const nowMs = BigInt(Date.now());

  const updated = await prisma.$transaction(async (tx) => {
    await tx.watchRoom.update({
      where: { id: roomId },
      data: { mediaId },
    });
    await tx.roomPlaybackState.upsert({
      where: { roomId },
      update: {
        isPlaying: false,
        positionSec: 0,
        playbackRate: 1,
        sequence: nextSeq,
        updatedById: userId,
        serverTimeMs: nowMs,
      },
      create: {
        roomId,
        isPlaying: false,
        positionSec: 0,
        playbackRate: 1,
        sequence: nextSeq,
        updatedById: userId,
        serverTimeMs: nowMs,
      },
    });
    return tx.watchRoom.findUniqueOrThrow({ where: { id: roomId }, include: roomInclude });
  });

  const dto = toWatchRoomDto(updated);
  if (dto.playbackState) {
    await setRoomRuntimeCache(roomId, { ...dto.playbackState, mediaId });
    emitToRoom(roomId, SOCKET_EVENTS.VIDEO_CHANGE, {
      roomId,
      mediaId,
      media: dto.media,
      isPlaying: false,
      positionSec: 0,
      playbackRate: 1,
      sequence: dto.playbackState.sequence,
      serverTimeMs: dto.playbackState.serverTimeMs,
      updatedById: userId,
    });
  }
  emitToRoom(roomId, SOCKET_EVENTS.ROOM_UPDATED, { room: dto });
  return dto;
}

export async function inviteFriendToRoom(
  roomId: string,
  inviterId: string,
  friendUserId: string,
) {
  const room = await prisma.watchRoom.findUnique({
    where: { id: roomId },
    include: { participants: { where: { userId: inviterId, leftAt: null } } },
  });
  if (!room || room.status === 'ENDED') throw new NotFoundError('Active watch room not found');
  if (room.hostId !== inviterId && room.participants.length === 0) {
    throw new ForbiddenError('Only participants can invite friends to this room');
  }

  if (await isBlockedBetween(inviterId, friendUserId)) {
    throw new ForbiddenError('Cannot invite user due to block settings');
  }

  const invitee = await prisma.user.findUnique({
    where: { id: friendUserId },
    select: { id: true, isActive: true, deletedAt: true },
  });
  if (!invitee || invitee.deletedAt || !invitee.isActive) {
    throw new NotFoundError('Invited friend was not found');
  }

  const { inv, notifDto } = await prisma.$transaction(async (tx) => {
    const createdInv = await tx.roomInvitation.upsert({
      where: { roomId_inviteeId: { roomId, inviteeId: friendUserId } },
      update: { inviterId, status: 'PENDING' },
      create: { roomId, inviterId, inviteeId: friendUserId, status: 'PENDING' },
      include: {
        room: { select: { name: true, inviteCode: true } },
        inviter: { include: compactUserInclude },
      },
    });

    const notif = await tx.notification.create({
      data: {
        userId: friendUserId,
        type: 'ROOM_INVITATION',
        title: `Watch Party Invite: ${room.name}`,
        body: `${createdInv.inviter.profile?.displayName ?? createdInv.inviter.username} invited you to join ${room.name} (${room.inviteCode}).`,
        payload: { roomId, inviteCode: room.inviteCode, invitationId: createdInv.id },
      },
    });

    return { inv: createdInv, notifDto: notif };
  });

  const dto = toRoomInvitationDto(inv);
  emitToUser(friendUserId, 'room:invitation', dto);
  emitToUser(friendUserId, SOCKET_EVENTS.NOTIFICATION_NEW, {
    id: notifDto.id,
    userId: notifDto.userId,
    type: notifDto.type,
    title: notifDto.title,
    body: notifDto.body,
    payload: { roomId, inviteCode: room.inviteCode, invitationId: inv.id },
    readAt: null,
    createdAt: notifDto.createdAt.toISOString(),
  });
  return dto;
}

export async function startScheduledWatchRoom(roomId: string, hostUserId: string): Promise<WatchRoomDto> {
  const existing = await prisma.watchRoom.findUnique({
    where: { id: roomId },
    include: {
      participants: { select: { userId: true } },
      invitations: { where: { status: { in: ['PENDING', 'ACCEPTED'] } }, select: { inviteeId: true } },
    },
  });
  if (!existing) throw new NotFoundError('Watch party room not found');
  if (existing.hostId !== hostUserId) {
    throw new ForbiddenError('Only the host can start this scheduled watch party');
  }
  if (existing.status === 'ENDED') {
    throw new BadRequestError('This watch party has already ended', 'ROOM_ENDED');
  }

  const updated = await prisma.watchRoom.update({
    where: { id: roomId },
    data: { status: 'ACTIVE' },
    include: roomInclude,
  });

  const dto = toWatchRoomDto(updated);
  emitToRoom(roomId, SOCKET_EVENTS.ROOM_UPDATED, { room: dto });

  const recipientIds = new Set<string>([
    ...existing.participants.map((p) => p.userId),
    ...existing.invitations.map((i) => i.inviteeId),
  ]);
  for (const uid of recipientIds) {
    emitToUser(uid, SOCKET_EVENTS.ROOM_UPDATED, { room: dto });
    if (uid !== hostUserId) {
      void notifyUser({
        userId: uid,
        type: 'ROOM_REMINDER',
        title: `${existing.name} is starting now!`,
        body: `Your scheduled watch party (${existing.inviteCode}) is now live.`,
        payload: { roomId: existing.id, inviteCode: existing.inviteCode },
      });
    }
  }
  return dto;
}

export async function sendScheduledRoomReminders(
  roomId: string,
  requesterId: string,
): Promise<{ notifiedCount: number }> {
  const room = await prisma.watchRoom.findUnique({
    where: { id: roomId },
    include: {
      participants: { where: { leftAt: null }, select: { userId: true } },
      invitations: {
        where: { status: { in: ['PENDING', 'ACCEPTED'] } },
        select: { inviteeId: true },
      },
    },
  });
  if (!room || room.status === 'ENDED') {
    throw new NotFoundError('Active or scheduled watch party not found');
  }
  if (room.hostId !== requesterId) {
    throw new ForbiddenError('Only the host can send watch party reminders');
  }

  const targets = Array.from(
    new Set<string>([
      room.hostId,
      ...room.participants.map((p) => p.userId),
      ...room.invitations.map((i) => i.inviteeId),
    ]),
  );

  let count = 0;
  const whenLabel = room.scheduledFor
    ? new Date(room.scheduledFor).toLocaleString()
    : 'starting soon';
  for (const uid of targets) {
    if (uid === requesterId && targets.length > 1) continue;
    await notifyUser({
      userId: uid,
      type: 'ROOM_REMINDER',
      title: `Reminder: ${room.name}`,
      body: `Scheduled watch party (${room.inviteCode}) · ${whenLabel}.`,
      payload: { roomId: room.id, inviteCode: room.inviteCode, scheduledFor: room.scheduledFor?.toISOString() ?? null },
    });
    emitToUser(uid, SOCKET_EVENTS.ROOM_REMINDER, {
      roomId: room.id,
      roomName: room.name,
      inviteCode: room.inviteCode,
      scheduledFor: room.scheduledFor?.toISOString() ?? null,
    });
    count += 1;
  }

  return { notifiedCount: count };
}

export async function sweepDueScheduledRoomReminders(): Promise<number> {
  const now = Date.now();
  const soon = new Date(now + 15 * 60 * 1000);
  const rows = await prisma.watchRoom.findMany({
    where: {
      status: 'SCHEDULED',
      scheduledFor: { lte: soon },
    },
    include: {
      participants: { where: { leftAt: null }, select: { userId: true } },
      invitations: {
        where: { status: { in: ['PENDING', 'ACCEPTED'] } },
        select: { inviteeId: true },
      },
    },
    take: 25,
  });

  let sent = 0;
  for (const room of rows) {
    const targets = new Set<string>([
      room.hostId,
      ...room.participants.map((p) => p.userId),
      ...room.invitations.map((i) => i.inviteeId),
    ]);
    for (const uid of targets) {
      const key = `${room.id}:${uid}`;
      if (sentReminderKeys.has(key)) continue;
      sentReminderKeys.add(key);
      if (sentReminderKeys.size > 5000) {
        sentReminderKeys.clear();
      }
      await notifyUser({
        userId: uid,
        type: 'ROOM_REMINDER',
        title: `Upcoming Watch Party: ${room.name}`,
        body: `"${room.name}" (${room.inviteCode}) starts soon!`,
        payload: {
          roomId: room.id,
          inviteCode: room.inviteCode,
          scheduledFor: room.scheduledFor?.toISOString() ?? null,
        },
      });
      emitToUser(uid, SOCKET_EVENTS.ROOM_REMINDER, {
        roomId: room.id,
        roomName: room.name,
        inviteCode: room.inviteCode,
        scheduledFor: room.scheduledFor?.toISOString() ?? null,
      });
      sent += 1;
    }
  }
  return sent;
}

export async function listPendingRoomInvitations(userId: string) {
  const rows = await prisma.roomInvitation.findMany({
    where: {
      inviteeId: userId,
      status: 'PENDING',
      room: { status: { in: ['ACTIVE', 'SCHEDULED'] } },
    },
    include: {
      room: { select: { name: true, inviteCode: true } },
      inviter: { include: compactUserInclude },
    },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(toRoomInvitationDto);
}

export async function respondToRoomInvitation(
  invitationId: string,
  userId: string,
  accept: boolean,
) {
  const inv = await prisma.roomInvitation.findUnique({
    where: { id: invitationId },
    include: {
      room: { select: { id: true, name: true, inviteCode: true } },
      inviter: { include: compactUserInclude },
    },
  });
  if (!inv) throw new NotFoundError('Invitation not found');
  if (inv.inviteeId !== userId) {
    throw new ForbiddenError('This invitation belongs to another user');
  }

  if (!accept) {
    const declined = await prisma.roomInvitation.update({
      where: { id: invitationId },
      data: { status: 'DECLINED' },
      include: {
        room: { select: { name: true, inviteCode: true } },
        inviter: { include: compactUserInclude },
      },
    });
    return { invitation: toRoomInvitationDto(declined), room: null };
  }

  const room = await joinWatchRoom(inv.roomId, userId, { inviteCode: inv.room.inviteCode });
  const accepted = await prisma.roomInvitation.findUniqueOrThrow({
    where: { id: invitationId },
    include: {
      room: { select: { name: true, inviteCode: true } },
      inviter: { include: compactUserInclude },
    },
  });
  return { invitation: toRoomInvitationDto(accepted), room };
}

export async function transferRoomHost(
  roomId: string,
  currentHostId: string,
  newHostUserId: string,
) {
  const room = await prisma.watchRoom.findUnique({
    where: { id: roomId },
    include: {
      participants: { where: { leftAt: null } },
      conversation: { select: { id: true } },
    },
  });
  if (!room) throw new NotFoundError('Watch party room not found');
  if (room.hostId !== currentHostId) {
    throw new ForbiddenError('Only the current host can transfer host permissions');
  }
  const targetParticipant = room.participants.find((p) => p.userId === newHostUserId);
  if (!targetParticipant) {
    throw new BadRequestError('Target user is not currently in this room');
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.watchRoom.update({
      where: { id: roomId },
      data: { hostId: newHostUserId },
    });
    await tx.roomParticipant.update({
      where: { roomId_userId: { roomId, userId: currentHostId } },
      data: { role: 'PARTICIPANT' },
    });
    await tx.roomParticipant.update({
      where: { roomId_userId: { roomId, userId: newHostUserId } },
      data: { role: 'HOST' },
    });
    if (room.conversation?.id) {
      await tx.conversationMember.updateMany({
        where: { conversationId: room.conversation.id, userId: newHostUserId },
        data: { isAdmin: true },
      });
    }
    return tx.watchRoom.findUniqueOrThrow({ where: { id: roomId }, include: roomInclude });
  });

  const dto = toWatchRoomDto(updated);
  emitToRoom(roomId, SOCKET_EVENTS.ROOM_UPDATED, { room: dto });
  return dto;
}

export async function muteRoomParticipant(
  roomId: string,
  hostUserId: string,
  targetUserId: string,
  isMuted: boolean,
) {
  const room = await prisma.watchRoom.findUnique({ where: { id: roomId } });
  if (!room) throw new NotFoundError('Watch party room not found');
  if (room.hostId !== hostUserId) {
    throw new ForbiddenError('Only the room host can mute participants');
  }
  if (targetUserId === hostUserId) {
    throw new BadRequestError('Host cannot mute themselves');
  }

  await prisma.roomParticipant.update({
    where: { roomId_userId: { roomId, userId: targetUserId } },
    data: { isMuted },
  });

  const updated = await prisma.watchRoom.findUniqueOrThrow({
    where: { id: roomId },
    include: roomInclude,
  });
  const dto = toWatchRoomDto(updated);
  emitToRoom(roomId, SOCKET_EVENTS.ROOM_UPDATED, { room: dto });
  return dto;
}

export async function removeRoomParticipant(
  roomId: string,
  hostUserId: string,
  targetUserId: string,
) {
  const room = await prisma.watchRoom.findUnique({
    where: { id: roomId },
    include: { conversation: { select: { id: true } } },
  });
  if (!room) throw new NotFoundError('Watch party room not found');
  if (room.hostId !== hostUserId) {
    throw new ForbiddenError('Only the room host can remove participants');
  }
  if (targetUserId === hostUserId) {
    throw new BadRequestError('Host cannot remove themselves');
  }

  await prisma.$transaction(async (tx) => {
    await tx.roomParticipant.updateMany({
      where: { roomId, userId: targetUserId },
      data: { leftAt: new Date() },
    });
    if (room.conversation?.id) {
      await tx.conversationMember.deleteMany({
        where: { conversationId: room.conversation.id, userId: targetUserId },
      });
    }
  });

  emitToUser(targetUserId, SOCKET_EVENTS.ROOM_KICKED, { roomId });
  const updated = await prisma.watchRoom.findUniqueOrThrow({
    where: { id: roomId },
    include: roomInclude,
  });
  const dto = toWatchRoomDto(updated);
  emitToRoom(roomId, SOCKET_EVENTS.ROOM_PARTICIPANT_LEFT, {
    roomId,
    userId: targetUserId,
    participants: dto.participants,
  });
  emitToRoom(roomId, SOCKET_EVENTS.ROOM_UPDATED, { room: dto });

  return { removed: true };
}

export async function getRoomStreamAccess(roomId: string, userId: string) {
  const room = await prisma.watchRoom.findUnique({
    where: { id: roomId },
    include: {
      participants: { where: { userId, leftAt: null } },
    },
  });
  if (!room) throw new NotFoundError('Watch party room not found');
  if (room.status === 'ENDED') throw new BadRequestError('This watch party has ended');
  const isActiveParticipant = room.participants.some(
    (p) => p.userId === userId && p.leftAt === null,
  );
  if (room.hostId !== userId && !isActiveParticipant) {
    throw new ForbiddenError('Join the watch party first to stream its media');
  }
  if (!room.mediaId) {
    throw new NotFoundError('No video has been selected in this watch party yet', 'NO_ROOM_MEDIA');
  }

  return getStreamAccessForMedia(room.mediaId, userId, undefined, {
    allowAuthorizedViewer: true,
    roomId: room.id,
  });
}

export async function getRoomSyncState(
  roomId: string,
  userId: string,
): Promise<{ playbackState: RoomPlaybackStateDto; serverTimeMs: number }> {
  await getWatchRoomById(roomId, userId);
  const state = await prisma.roomPlaybackState.findUnique({ where: { roomId } });
  if (!state) {
    throw new NotFoundError('Room playback state unavailable');
  }
  return {
    playbackState: toRoomPlaybackStateDto(state),
    serverTimeMs: Date.now(),
  };
}
