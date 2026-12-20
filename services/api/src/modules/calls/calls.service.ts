import {
  SOCKET_EVENTS,
  type CallSessionDto,
  type IceConfigDto,
  type IceServerDto,
  type VoiceParticipantStateDto,
} from '@flickfusion/shared-types';
import type { StartCallInput } from '@flickfusion/validation';
import { env } from '../../config/env.js';
import { toCompactUserDto } from '../../lib/dto.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { compactUserInclude, isBlockedBetween } from '../../lib/socialGuards.js';
import { emitToRoom, emitToUser } from '../../realtime/hub.js';
import { notifyUser } from '../notifications/notifications.service.js';

interface CallRuntimeState {
  id: string;
  initiatorId: string;
  watchRoomId: string | null;
  conversationId: string | null;
  participantIds: Set<string>;
  joinedVoiceIds: Set<string>;
  mutedUserIds: Set<string>;
  speakingUserIds: Set<string>;
}

const activeCallsRuntime = new Map<string, CallRuntimeState>();
const roomVoiceRuntime = new Map<string, Map<string, VoiceParticipantStateDto>>();

export function getIceServersConfig(): IceConfigDto {
  const iceServers: IceServerDto[] = [];
  if (env.STUN_SERVER_URL) {
    iceServers.push({ urls: env.STUN_SERVER_URL });
  }
  if (env.TURN_SERVER_URL) {
    iceServers.push({
      urls: env.TURN_SERVER_URL,
      ...(env.TURN_USERNAME ? { username: env.TURN_USERNAME } : {}),
      ...(env.TURN_CREDENTIAL ? { credential: env.TURN_CREDENTIAL } : {}),
    });
  }

  return {
    iceServers,
    turnConfigured: env.isTurnConfigured,
    architectureMode: 'mesh-p2p',
    sfuRecommendedThreshold: 6,
    recommendedSfu: 'livekit-or-mediasoup',
  };
}

async function hydrateCallSessionDto(callId: string): Promise<CallSessionDto> {
  const row = await prisma.callSession.findUniqueOrThrow({
    where: { id: callId },
    include: { initiator: { include: compactUserInclude } },
  });
  const runtime = activeCallsRuntime.get(row.id);
  return {
    id: row.id,
    initiatorId: row.initiatorId,
    initiator: toCompactUserDto(row.initiator),
    watchRoomId: row.watchRoomId,
    conversationId: runtime?.conversationId ?? null,
    callType: row.callType,
    status: row.status,
    participantIds: runtime ? Array.from(runtime.participantIds) : [row.initiatorId],
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt ? row.endedAt.toISOString() : null,
  };
}

export async function startCallSession(
  initiatorId: string,
  input: StartCallInput,
): Promise<CallSessionDto> {
  const targetSet = new Set<string>(input.targetUserIds ?? []);
  let effectiveCallType = input.callType;

  if (input.watchRoomId) {
    const room = await prisma.watchRoom.findUnique({
      where: { id: input.watchRoomId },
      include: { participants: { where: { leftAt: null }, select: { userId: true } } },
    });
    if (!room || room.status === 'ENDED') {
      throw new NotFoundError('Active watch party room not found');
    }
    const isMember =
      room.hostId === initiatorId || room.participants.some((p) => p.userId === initiatorId);
    if (!isMember) {
      throw new ForbiddenError('Join the watch party before starting its voice channel');
    }
    effectiveCallType = 'ROOM_VOICE';
    for (const p of room.participants) {
      targetSet.add(p.userId);
    }
  } else if (input.conversationId) {
    const conv = await prisma.conversation.findUnique({
      where: { id: input.conversationId },
      include: { members: { select: { userId: true } } },
    });
    if (!conv) throw new NotFoundError('Conversation not found');
    if (!conv.members.some((m) => m.userId === initiatorId)) {
      throw new ForbiddenError('You do not belong to this conversation');
    }
    for (const m of conv.members) {
      targetSet.add(m.userId);
    }
    effectiveCallType = conv.members.length > 2 ? 'GROUP_VOICE' : 'DIRECT_VOICE';
  }

  targetSet.add(initiatorId);
  const peers = Array.from(targetSet).filter((id) => id !== initiatorId);
  if (peers.length === 0 && !input.watchRoomId) {
    throw new BadRequestError('At least one recipient is required to place a call');
  }

  for (const peerId of peers) {
    if (await isBlockedBetween(initiatorId, peerId)) {
      throw new ForbiddenError('Cannot call a blocked user');
    }
  }

  const created = await prisma.callSession.create({
    data: {
      initiatorId,
      watchRoomId: input.watchRoomId ?? null,
      callType: effectiveCallType,
      status: input.watchRoomId ? 'ACTIVE' : 'RINGING',
    },
  });

  activeCallsRuntime.set(created.id, {
    id: created.id,
    initiatorId,
    watchRoomId: input.watchRoomId ?? null,
    conversationId: input.conversationId ?? null,
    participantIds: targetSet,
    joinedVoiceIds: new Set([initiatorId]),
    mutedUserIds: new Set(),
    speakingUserIds: new Set(),
  });

  const dto = await hydrateCallSessionDto(created.id);

  for (const peerId of peers) {
    emitToUser(peerId, SOCKET_EVENTS.CALL_INVITE, dto);
  }
  if (input.watchRoomId) {
    emitToRoom(input.watchRoomId, SOCKET_EVENTS.CALL_STATE, dto);
  }

  if (!input.watchRoomId && !env.isTest) {
    setTimeout(() => {
      void markUnansweredCallMissed(created.id);
    }, 45_000);
  }

  return dto;
}

async function markUnansweredCallMissed(callId: string): Promise<void> {
  const row = await prisma.callSession.findUnique({
    where: { id: callId },
    include: { initiator: { include: compactUserInclude } },
  });
  if (!row || row.status !== 'RINGING') return;

  await prisma.callSession.update({
    where: { id: callId },
    data: { status: 'MISSED', endedAt: new Date() },
  });

  const dto = await hydrateCallSessionDto(callId);
  const runtime = activeCallsRuntime.get(callId);
  const callerName = row.initiator.profile?.displayName ?? row.initiator.username;
  for (const uid of runtime?.participantIds ?? []) {
    emitToUser(uid, SOCKET_EVENTS.CALL_STATE, dto);
    if (uid !== row.initiatorId) {
      void notifyUser({
        userId: uid,
        type: 'MISSED_CALL',
        title: `Missed voice call from ${callerName}`,
        body: `You missed a ${row.callType === 'GROUP_VOICE' ? 'group ' : ''}voice call.`,
        payload: { callId, initiatorId: row.initiatorId },
      });
    }
  }
  activeCallsRuntime.delete(callId);
}

export async function acceptCallSession(callId: string, userId: string): Promise<CallSessionDto> {
  const row = await prisma.callSession.findUnique({ where: { id: callId } });
  if (!row) throw new NotFoundError('Call session not found');
  const runtime = activeCallsRuntime.get(callId);
  if (runtime && !runtime.participantIds.has(userId)) {
    throw new ForbiddenError('You were not invited to this call');
  }

  if (row.status === 'ENDED' || row.status === 'DECLINED' || row.status === 'MISSED') {
    throw new BadRequestError('This call has already ended', 'CALL_ALREADY_ENDED');
  }

  await prisma.callSession.update({
    where: { id: callId },
    data: { status: 'ACTIVE' },
  });

  runtime?.joinedVoiceIds.add(userId);
  const dto = await hydrateCallSessionDto(callId);

  for (const uid of runtime?.participantIds ?? [row.initiatorId, userId]) {
    emitToUser(uid, SOCKET_EVENTS.CALL_STATE, dto);
  }
  if (row.watchRoomId) {
    emitToRoom(row.watchRoomId, SOCKET_EVENTS.CALL_STATE, dto);
  }
  return dto;
}

export async function declineCallSession(callId: string, userId: string): Promise<CallSessionDto> {
  const row = await prisma.callSession.findUnique({
    where: { id: callId },
    include: { initiator: { include: compactUserInclude } },
  });
  if (!row) throw new NotFoundError('Call session not found');
  const runtime = activeCallsRuntime.get(callId);
  if (runtime && !runtime.participantIds.has(userId)) {
    throw new ForbiddenError('You were not invited to this call');
  }

  if (row.callType === 'DIRECT_VOICE' && row.status === 'RINGING') {
    await prisma.callSession.update({
      where: { id: callId },
      data: { status: 'DECLINED', endedAt: new Date() },
    });
  }

  const dto = await hydrateCallSessionDto(callId);
  for (const uid of runtime?.participantIds ?? [row.initiatorId, userId]) {
    emitToUser(uid, SOCKET_EVENTS.CALL_STATE, dto);
  }
  if (row.callType === 'DIRECT_VOICE') {
    activeCallsRuntime.delete(callId);
  }
  return dto;
}

export async function endCallSession(callId: string, userId: string): Promise<CallSessionDto> {
  const row = await prisma.callSession.findUnique({
    where: { id: callId },
    include: { initiator: { include: compactUserInclude } },
  });
  if (!row) throw new NotFoundError('Call session not found');
  const runtime = activeCallsRuntime.get(callId);
  if (row.initiatorId !== userId && runtime && !runtime.participantIds.has(userId)) {
    throw new ForbiddenError('You do not belong to this call');
  }

  const nextStatus = row.status === 'RINGING' && row.initiatorId === userId ? 'MISSED' : 'ENDED';
  await prisma.callSession.update({
    where: { id: callId },
    data: { status: nextStatus, endedAt: new Date() },
  });

  const dto = await hydrateCallSessionDto(callId);
  const callerName = row.initiator.profile?.displayName ?? row.initiator.username;
  for (const uid of runtime?.participantIds ?? [row.initiatorId, userId]) {
    emitToUser(uid, SOCKET_EVENTS.CALL_END, { callId, endedBy: userId, status: nextStatus });
    emitToUser(uid, SOCKET_EVENTS.CALL_STATE, dto);
    if (nextStatus === 'MISSED' && uid !== row.initiatorId) {
      void notifyUser({
        userId: uid,
        type: 'MISSED_CALL',
        title: `Missed voice call from ${callerName}`,
        body: 'The caller hung up before you could answer.',
        payload: { callId, initiatorId: row.initiatorId },
      });
    }
  }
  if (row.watchRoomId) {
    emitToRoom(row.watchRoomId, SOCKET_EVENTS.CALL_END, {
      callId,
      watchRoomId: row.watchRoomId,
      endedBy: userId,
    });
  }
  activeCallsRuntime.delete(callId);
  return dto;
}

export async function listActiveCallsForUser(userId: string): Promise<CallSessionDto[]> {
  const relevantIds: string[] = [];
  for (const [id, rt] of activeCallsRuntime.entries()) {
    if (rt.participantIds.has(userId)) relevantIds.push(id);
  }
  if (relevantIds.length === 0) return [];

  const rows = await prisma.callSession.findMany({
    where: { id: { in: relevantIds }, status: { in: ['RINGING', 'ACTIVE'] } },
    orderBy: { startedAt: 'desc' },
  });
  return Promise.all(rows.map((r) => hydrateCallSessionDto(r.id)));
}

export async function canRelayCallSignal(params: {
  senderId: string;
  targetUserId: string;
  callId?: string;
  roomId?: string;
}): Promise<boolean> {
  if (params.callId) {
    const rt = activeCallsRuntime.get(params.callId);
    if (rt) {
      return rt.participantIds.has(params.senderId) && rt.participantIds.has(params.targetUserId);
    }
  }

  if (params.roomId) {
    const voiceMap = roomVoiceRuntime.get(params.roomId);
    if (voiceMap && voiceMap.has(params.senderId) && voiceMap.has(params.targetUserId)) {
      return true;
    }
    const room = await prisma.watchRoom.findUnique({
      where: { id: params.roomId },
      include: { participants: { where: { leftAt: null }, select: { userId: true } } },
    });
    if (!room || room.status === 'ENDED') return false;
    const members = new Set<string>([room.hostId, ...room.participants.map((p) => p.userId)]);
    return members.has(params.senderId) && members.has(params.targetUserId);
  }

  return false;
}

export async function joinRoomVoiceChannel(
  roomId: string,
  user: { userId: string; username: string; displayName: string },
): Promise<VoiceParticipantStateDto[]> {
  const room = await prisma.watchRoom.findUnique({
    where: { id: roomId },
    include: { participants: { where: { leftAt: null }, select: { userId: true } } },
  });
  if (!room || room.status === 'ENDED') {
    throw new NotFoundError('Watch party room is not active');
  }
  const allowed =
    room.hostId === user.userId || room.participants.some((p) => p.userId === user.userId);
  if (!allowed) {
    throw new ForbiddenError('Join the watch party first to enter its voice channel');
  }

  let map = roomVoiceRuntime.get(roomId);
  if (!map) {
    map = new Map<string, VoiceParticipantStateDto>();
    roomVoiceRuntime.set(roomId, map);
  }

  const profileRow = await prisma.userProfile.findUnique({
    where: { userId: user.userId },
    select: { avatarUrl: true },
  });

  map.set(user.userId, {
    userId: user.userId,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: profileRow?.avatarUrl ?? null,
    isMuted: false,
    isSpeaking: false,
    joinedAt: new Date().toISOString(),
  });

  const list = Array.from(map.values());
  emitToRoom(roomId, SOCKET_EVENTS.VOICE_PARTICIPANTS, { roomId, participants: list });
  return list;
}

export function leaveRoomVoiceChannel(roomId: string, userId: string): VoiceParticipantStateDto[] {
  const map = roomVoiceRuntime.get(roomId);
  if (!map) return [];
  map.delete(userId);
  const list = Array.from(map.values());
  if (list.length === 0) {
    roomVoiceRuntime.delete(roomId);
  }
  emitToRoom(roomId, SOCKET_EVENTS.VOICE_PARTICIPANTS, { roomId, participants: list });
  return list;
}

export function leaveAllVoiceChannelsForUser(userId: string): void {
  for (const [roomId, map] of roomVoiceRuntime.entries()) {
    if (map.has(userId)) {
      leaveRoomVoiceChannel(roomId, userId);
    }
  }
}

export function updateRoomVoiceState(params: {
  roomId: string;
  userId: string;
  isMuted?: boolean;
  isSpeaking?: boolean;
}): VoiceParticipantStateDto[] {
  const map = roomVoiceRuntime.get(params.roomId);
  if (!map) return [];
  const existing = map.get(params.userId);
  if (!existing) return Array.from(map.values());

  map.set(params.userId, {
    ...existing,
    ...(params.isMuted !== undefined ? { isMuted: params.isMuted } : {}),
    ...(params.isSpeaking !== undefined ? { isSpeaking: params.isSpeaking } : {}),
  });
  const list = Array.from(map.values());
  emitToRoom(params.roomId, SOCKET_EVENTS.VOICE_PARTICIPANTS, { roomId: params.roomId, participants: list });
  return list;
}

export function getRoomVoiceParticipants(roomId: string): VoiceParticipantStateDto[] {
  const map = roomVoiceRuntime.get(roomId);
  return map ? Array.from(map.values()) : [];
}
