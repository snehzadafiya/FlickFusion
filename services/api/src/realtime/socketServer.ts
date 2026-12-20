import type http from 'node:http';
import { Server, type Socket } from 'socket.io';
import { EventDeduplicator, projectPlaybackPosition } from '@flickfusion/config';
import { SOCKET_EVENTS, type RoomSocketSyncPayload } from '@flickfusion/shared-types';
import {
  createWatchRoomSchema,
  editMessageSchema,
  messageReactionSchema,
  sendMessageSchema,
} from '@flickfusion/validation';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { sha256Hex, timingSafeEqualHex } from '../lib/crypto.js';
import { toRoomPlaybackStateDto } from '../lib/dto.js';
import { prisma } from '../lib/prisma.js';
import { setPresenceCache, setRoomRuntimeCache } from '../lib/redis.js';
import { verifyActiveSessionToken } from '../middleware/auth.js';
import {
  acceptCallSession,
  canRelayCallSignal,
  declineCallSession,
  endCallSession,
  getRoomVoiceParticipants,
  joinRoomVoiceChannel,
  leaveAllVoiceChannelsForUser,
  leaveRoomVoiceChannel,
  startCallSession,
  updateRoomVoiceState,
} from '../modules/calls/calls.service.js';
import { assertConversationMember } from '../modules/conversations/conversations.service.js';
import {
  editConversationMessage,
  markConversationRead,
  sendConversationMessage,
  toggleMessageReaction,
} from '../modules/messages/messages.service.js';
import { createWatchRoom, getWatchRoomById, updateRoomMedia } from '../modules/rooms/rooms.service.js';
import { registerHostRelaySocket, unregisterHostRelaySocket } from './hostRelay.js';
import { setSocketServer } from './hub.js';

interface SocketUserData {
  userId: string;
  sessionId: string;
  username: string;
  displayName: string;
}

type AckFn = (res: { ok: boolean; error?: string; data?: unknown }) => void;

const onlineSocketCounts = new Map<string, number>();
const eventDeduplicator = new EventDeduplicator(1000);

function respondAck(ack: unknown, payload: { ok: boolean; error?: string; data?: unknown }) {
  if (typeof ack === 'function') {
    (ack as AckFn)(payload);
  }
}

async function applyPlaybackAction(params: {
  roomId: string;
  userId: string;
  action: 'play' | 'pause' | 'seek' | 'rate';
  positionSec?: number;
  playbackRate?: number;
  eventId?: string;
}): Promise<{ payload: RoomSocketSyncPayload; isDuplicate: boolean }> {
  if (params.eventId && eventDeduplicator.hasSeenOrAdd(`${params.roomId}:${params.eventId}`)) {
    const existing = await prisma.watchRoom.findUniqueOrThrow({
      where: { id: params.roomId },
      include: { playbackState: true },
    });
    return {
      isDuplicate: true,
      payload: {
        roomId: params.roomId,
        isPlaying: existing.playbackState?.isPlaying ?? false,
        positionSec: existing.playbackState?.positionSec ?? 0,
        playbackRate: existing.playbackState?.playbackRate ?? 1,
        sequence: existing.playbackState?.sequence ?? 1,
        serverTimeMs: Number(existing.playbackState?.serverTimeMs ?? Date.now()),
        updatedById: existing.playbackState?.updatedById ?? params.userId,
        mediaId: existing.mediaId,
        eventId: params.eventId,
      },
    };
  }

  const room = await prisma.watchRoom.findUnique({
    where: { id: params.roomId },
    include: { playbackState: true },
  });
  if (!room || room.status === 'ENDED') {
    throw new Error('Watch party room is not active');
  }
  if (room.hostId !== params.userId) {
    throw new Error('Only the room host can control synchronized playback');
  }

  const prev = room.playbackState;
  const nowMs = Date.now();
  const projectedNow = prev
    ? projectPlaybackPosition(
        {
          isPlaying: prev.isPlaying,
          positionSec: prev.positionSec,
          playbackRate: prev.playbackRate,
          serverTimeMs: Number(prev.serverTimeMs),
        },
        nowMs,
      )
    : 0;

  let nextIsPlaying = prev?.isPlaying ?? false;
  let nextPositionSec =
    typeof params.positionSec === 'number' && Number.isFinite(params.positionSec)
      ? Math.max(0, params.positionSec)
      : projectedNow;
  let nextRate =
    typeof params.playbackRate === 'number' && Number.isFinite(params.playbackRate)
      ? Math.max(0.5, Math.min(2, params.playbackRate))
      : (prev?.playbackRate ?? 1);

  if (params.action === 'play') {
    nextIsPlaying = true;
  } else if (params.action === 'pause') {
    nextIsPlaying = false;
  } else if (params.action === 'seek') {
    nextPositionSec = Math.max(0, params.positionSec ?? projectedNow);
  } else if (params.action === 'rate') {
    nextPositionSec = projectedNow;
    nextRate = Math.max(0.5, Math.min(2, params.playbackRate ?? 1));
  }

  const nextSeq = (prev?.sequence ?? 0) + 1;

  const saved = await prisma.roomPlaybackState.upsert({
    where: { roomId: params.roomId },
    update: {
      isPlaying: nextIsPlaying,
      positionSec: nextPositionSec,
      playbackRate: nextRate,
      sequence: nextSeq,
      updatedById: params.userId,
      serverTimeMs: BigInt(nowMs),
    },
    create: {
      roomId: params.roomId,
      isPlaying: nextIsPlaying,
      positionSec: nextPositionSec,
      playbackRate: nextRate,
      sequence: nextSeq,
      updatedById: params.userId,
      serverTimeMs: BigInt(nowMs),
    },
  });

  const payload: RoomSocketSyncPayload = {
    roomId: params.roomId,
    isPlaying: saved.isPlaying,
    positionSec: saved.positionSec,
    playbackRate: saved.playbackRate,
    sequence: saved.sequence,
    serverTimeMs: Number(saved.serverTimeMs),
    updatedById: saved.updatedById,
    mediaId: room.mediaId,
    ...(params.eventId ? { eventId: params.eventId } : {}),
  };

  await setRoomRuntimeCache(params.roomId, payload as unknown as Record<string, unknown>);
  return { payload, isDuplicate: false };
}

export function attachSocketServer(httpServer: http.Server): Server {
  const io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (!origin || env.corsOrigins.includes(origin) || origin === env.WEB_APP_URL) {
          callback(null, true);
          return;
        }
        callback(new Error(`Socket origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    },
    pingInterval: 20000,
    pingTimeout: 10000,
  });

  io.use(async (socket, next) => {
    try {
      const authToken =
        typeof socket.handshake.auth?.token === 'string'
          ? socket.handshake.auth.token
          : undefined;
      const headerToken = socket.handshake.headers.authorization?.startsWith('Bearer ')
        ? socket.handshake.headers.authorization.slice('Bearer '.length).trim()
        : undefined;
      const token = authToken || headerToken;

      if (!token) {
        next(new Error('Unauthorized: missing access token'));
        return;
      }

      const session = await verifyActiveSessionToken(token);
      const user = await prisma.user.findUnique({
        where: { id: session.userId },
        select: {
          username: true,
          profile: { select: { displayName: true } },
        },
      });
      if (!user) {
        next(new Error('Unauthorized: user not found'));
        return;
      }

      (socket.data as SocketUserData) = {
        userId: session.userId,
        sessionId: session.sessionId,
        username: user.username,
        displayName: user.profile?.displayName ?? user.username,
      };
      next();
    } catch (err) {
      next(new Error(err instanceof Error ? err.message : 'Unauthorized socket connection'));
    }
  });

  io.on('connection', async (socket: Socket) => {
    const user = socket.data as SocketUserData;
    void socket.join(`user:${user.userId}`);

    const prevCount = onlineSocketCounts.get(user.userId) ?? 0;
    onlineSocketCounts.set(user.userId, prevCount + 1);
    if (prevCount === 0) {
      await prisma.userProfile
        .updateMany({
          where: { userId: user.userId },
          data: { presenceStatus: 'ONLINE', lastSeenAt: new Date() },
        })
        .catch(() => undefined);
      await setPresenceCache(user.userId, 'ONLINE');
      io.emit(SOCKET_EVENTS.USER_ONLINE, { userId: user.userId, presenceStatus: 'ONLINE' });
    }

    socket.on(SOCKET_EVENTS.TIME_PING, (_payload: unknown, ack: unknown) => {
      respondAck(ack, { ok: true, data: { serverTimeMs: Date.now() } });
    });

    socket.on(SOCKET_EVENTS.ROOM_CREATE, async (payload: unknown, ack: unknown) => {
      try {
        const parsed = createWatchRoomSchema.parse(payload);
        const room = await createWatchRoom(user.userId, parsed);
        void socket.join(`room:${room.id}`);
        if (room.conversationId) {
          void socket.join(`conversation:${room.conversationId}`);
        }
        respondAck(ack, { ok: true, data: { room } });
      } catch (err) {
        respondAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Room creation failed' });
      }
    });

    socket.on(SOCKET_EVENTS.ROOM_JOIN, async (payload: { roomId?: string }, ack: unknown) => {
      try {
        const roomId = String(payload?.roomId ?? '').trim();
        if (!roomId) throw new Error('roomId is required');
        const room = await getWatchRoomById(roomId, user.userId);
        const isActive = room.participants.some((p) => p.userId === user.userId);
        if (room.hostId !== user.userId && !isActive) {
          throw new Error('Join the watch party first before connecting playback sync');
        }
        void socket.join(`room:${room.id}`);
        if (room.conversationId) {
          void socket.join(`conversation:${room.conversationId}`);
        }
        const serverTimeMs = Date.now();
        const state = room.playbackState;
        socket.emit(SOCKET_EVENTS.ROOM_STATE, {
          room,
          playbackState: state,
          serverTimeMs,
        });
        socket.emit(SOCKET_EVENTS.VOICE_PARTICIPANTS, {
          roomId: room.id,
          participants: getRoomVoiceParticipants(room.id),
        });
        respondAck(ack, { ok: true, data: { room, serverTimeMs } });
      } catch (err) {
        respondAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Unable to join room' });
      }
    });

    socket.on(SOCKET_EVENTS.ROOM_LEAVE, (payload: { roomId?: string }, ack: unknown) => {
      const roomId = String(payload?.roomId ?? '').trim();
      if (roomId) {
        void socket.leave(`room:${roomId}`);
        leaveRoomVoiceChannel(roomId, user.userId);
      }
      respondAck(ack, { ok: true });
    });

    const handleControl =
      (action: 'play' | 'pause' | 'seek' | 'rate') =>
      async (
        payload: { roomId?: string; positionSec?: number; playbackRate?: number; eventId?: string },
        ack: unknown,
      ) => {
        try {
          const roomId = String(payload?.roomId ?? '').trim();
          if (!roomId) throw new Error('roomId is required');
          const result = await applyPlaybackAction({
            roomId,
            userId: user.userId,
            action,
            positionSec: payload.positionSec,
            playbackRate: payload.playbackRate,
            eventId: payload.eventId,
          });
          if (!result.isDuplicate) {
            io.to(`room:${roomId}`).emit(SOCKET_EVENTS.VIDEO_SYNC, result.payload);
          }
          respondAck(ack, { ok: true, data: result.payload });
        } catch (err) {
          respondAck(ack, {
            ok: false,
            error: err instanceof Error ? err.message : 'Playback control denied',
          });
        }
      };

    socket.on(SOCKET_EVENTS.VIDEO_PLAY, handleControl('play'));
    socket.on(SOCKET_EVENTS.VIDEO_PAUSE, handleControl('pause'));
    socket.on(SOCKET_EVENTS.VIDEO_SEEK, handleControl('seek'));
    socket.on(SOCKET_EVENTS.VIDEO_RATE, handleControl('rate'));

    socket.on(
      SOCKET_EVENTS.VIDEO_CHANGE,
      async (payload: { roomId?: string; mediaId?: string }, ack: unknown) => {
        try {
          const roomId = String(payload?.roomId ?? '').trim();
          const mediaId = String(payload?.mediaId ?? '').trim();
          if (!roomId || !mediaId) throw new Error('roomId and mediaId are required');
          const room = await updateRoomMedia(roomId, user.userId, mediaId);
          respondAck(ack, { ok: true, data: { room } });
        } catch (err) {
          respondAck(ack, {
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to change video',
          });
        }
      },
    );

    socket.on(SOCKET_EVENTS.VIDEO_SYNC, async (payload: { roomId?: string }, ack: unknown) => {
      try {
        const roomId = String(payload?.roomId ?? '').trim();
        const room = await getWatchRoomById(roomId, user.userId);
        const stateRow = await prisma.roomPlaybackState.findUnique({ where: { roomId } });
        const syncPayload: RoomSocketSyncPayload = stateRow
          ? {
              roomId,
              ...toRoomPlaybackStateDto(stateRow),
              mediaId: room.mediaId,
            }
          : {
              roomId,
              isPlaying: false,
              positionSec: 0,
              playbackRate: 1,
              sequence: 1,
              serverTimeMs: Date.now(),
              updatedById: room.hostId,
              mediaId: room.mediaId,
            };
        socket.emit(SOCKET_EVENTS.VIDEO_SYNC, syncPayload);
        respondAck(ack, { ok: true, data: syncPayload });
      } catch (err) {
        respondAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Sync failed' });
      }
    });

    socket.on(
      SOCKET_EVENTS.ROOM_REACTION,
      async (payload: { roomId?: string; emoji?: string }, ack: unknown) => {
        try {
          const roomId = String(payload?.roomId ?? '').trim();
          const emoji = String(payload?.emoji ?? '').trim().slice(0, 12);
          if (!roomId || !emoji) throw new Error('roomId and emoji required');
          const room = await getWatchRoomById(roomId, user.userId);
          const me = room.participants.find((p) => p.userId === user.userId);
          if (!me && room.hostId !== user.userId) {
            throw new Error('Join the room to react');
          }
          io.to(`room:${roomId}`).emit(SOCKET_EVENTS.ROOM_REACTION, {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            roomId,
            userId: user.userId,
            username: user.username,
            displayName: user.displayName,
            emoji,
          });
          respondAck(ack, { ok: true });
        } catch (err) {
          respondAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Reaction failed' });
        }
      },
    );

    socket.on('chat:join', async (payload: { conversationId?: string }, ack: unknown) => {
      try {
        const conversationId = String(payload?.conversationId ?? '').trim();
        await assertConversationMember(conversationId, user.userId);
        void socket.join(`conversation:${conversationId}`);
        respondAck(ack, { ok: true });
      } catch (err) {
        respondAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Forbidden' });
      }
    });

    socket.on(SOCKET_EVENTS.CHAT_MESSAGE, async (payload: unknown, ack: unknown) => {
      try {
        const raw = payload as { conversationId?: string; type?: string; content?: string; replyToId?: string };
        const conversationId = String(raw?.conversationId ?? '').trim();
        const parsed = sendMessageSchema.parse({
          type: raw?.type ?? 'TEXT',
          content: raw?.content,
          replyToId: raw?.replyToId,
        });
        const msg = await sendConversationMessage(conversationId, user.userId, parsed);
        respondAck(ack, { ok: true, data: { message: msg } });
      } catch (err) {
        respondAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Send failed' });
      }
    });

    socket.on(SOCKET_EVENTS.CHAT_EDITED, async (payload: unknown, ack: unknown) => {
      try {
        const raw = payload as { messageId?: string; content?: string };
        const parsed = editMessageSchema.parse({ content: raw?.content });
        const msg = await editConversationMessage(String(raw?.messageId ?? ''), user.userId, parsed);
        respondAck(ack, { ok: true, data: { message: msg } });
      } catch (err) {
        respondAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Edit failed' });
      }
    });

    socket.on(SOCKET_EVENTS.CHAT_REACTION, async (payload: unknown, ack: unknown) => {
      try {
        const raw = payload as { messageId?: string; emoji?: string };
        const parsed = messageReactionSchema.parse({ emoji: raw?.emoji });
        const msg = await toggleMessageReaction(String(raw?.messageId ?? ''), user.userId, parsed);
        respondAck(ack, { ok: true, data: { message: msg } });
      } catch (err) {
        respondAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Reaction failed' });
      }
    });

    socket.on(
      SOCKET_EVENTS.CHAT_TYPING,
      async (payload: { conversationId?: string; isTyping?: boolean }) => {
        try {
          const conversationId = String(payload?.conversationId ?? '').trim();
          if (!conversationId) return;
          await assertConversationMember(conversationId, user.userId);
          socket.to(`conversation:${conversationId}`).emit(SOCKET_EVENTS.CHAT_TYPING, {
            conversationId,
            userId: user.userId,
            username: user.username,
            displayName: user.displayName,
            isTyping: Boolean(payload?.isTyping),
          });
        } catch {
          // Ignore unauthorized typing probes silently
        }
      },
    );

    socket.on(SOCKET_EVENTS.CHAT_READ, async (payload: { conversationId?: string }, ack: unknown) => {
      try {
        const conversationId = String(payload?.conversationId ?? '').trim();
        const data = await markConversationRead(conversationId, user.userId);
        respondAck(ack, { ok: true, data });
      } catch (err) {
        respondAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Read receipt failed' });
      }
    });

    // =========================================================================
    // WebRTC Voice Channels & 1:1 / Group Call Signaling
    // =========================================================================

    socket.on(
      SOCKET_EVENTS.CALL_INVITE,
      async (
        payload: { callType?: 'DIRECT_VOICE' | 'GROUP_VOICE' | 'ROOM_VOICE'; conversationId?: string; watchRoomId?: string; targetUserIds?: string[] },
        ack: unknown,
      ) => {
        try {
          const call = await startCallSession(user.userId, {
            callType: payload?.callType ?? 'DIRECT_VOICE',
            conversationId: payload?.conversationId,
            watchRoomId: payload?.watchRoomId,
            targetUserIds: payload?.targetUserIds,
          });
          respondAck(ack, { ok: true, data: { call } });
        } catch (err) {
          respondAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Call invite failed' });
        }
      },
    );

    socket.on(
      SOCKET_EVENTS.CALL_ACCEPT,
      async (payload: { callId?: string }, ack: unknown) => {
        try {
          const callId = String(payload?.callId ?? '').trim();
          const call = await acceptCallSession(callId, user.userId);
          respondAck(ack, { ok: true, data: { call } });
        } catch (err) {
          respondAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Accept call failed' });
        }
      },
    );

    socket.on(
      SOCKET_EVENTS.CALL_DECLINE,
      async (payload: { callId?: string }, ack: unknown) => {
        try {
          const callId = String(payload?.callId ?? '').trim();
          const call = await declineCallSession(callId, user.userId);
          respondAck(ack, { ok: true, data: { call } });
        } catch (err) {
          respondAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Decline call failed' });
        }
      },
    );

    socket.on(SOCKET_EVENTS.VOICE_JOIN, async (payload: { roomId?: string }, ack: unknown) => {
      try {
        const roomId = String(payload?.roomId ?? '').trim();
        if (!roomId) throw new Error('roomId is required');
        void socket.join(`room:${roomId}`);
        const participants = await joinRoomVoiceChannel(roomId, user);
        respondAck(ack, { ok: true, data: { participants } });
      } catch (err) {
        respondAck(ack, {
          ok: false,
          error: err instanceof Error ? err.message : 'Could not join voice channel',
        });
      }
    });

    socket.on(SOCKET_EVENTS.VOICE_LEAVE, (payload: { roomId?: string }, ack: unknown) => {
      const roomId = String(payload?.roomId ?? '').trim();
      const participants = roomId ? leaveRoomVoiceChannel(roomId, user.userId) : [];
      respondAck(ack, { ok: true, data: { participants } });
    });

    socket.on(
      SOCKET_EVENTS.VOICE_MUTE,
      (payload: { roomId?: string; isMuted?: boolean }, ack: unknown) => {
        const roomId = String(payload?.roomId ?? '').trim();
        if (!roomId) {
          respondAck(ack, { ok: false, error: 'roomId is required' });
          return;
        }
        const participants = updateRoomVoiceState({
          roomId,
          userId: user.userId,
          isMuted: Boolean(payload?.isMuted),
        });
        respondAck(ack, { ok: true, data: { participants } });
      },
    );

    socket.on(
      SOCKET_EVENTS.VOICE_SPEAKING,
      (payload: { roomId?: string; isSpeaking?: boolean }) => {
        const roomId = String(payload?.roomId ?? '').trim();
        if (!roomId) return;
        updateRoomVoiceState({
          roomId,
          userId: user.userId,
          isSpeaking: Boolean(payload?.isSpeaking),
        });
      },
    );

    const relayWebRtcSignal =
      (event: string) =>
      async (
        payload: { targetUserId?: string; callId?: string; roomId?: string; sdp?: unknown; candidate?: unknown },
        ack: unknown,
      ) => {
        try {
          const targetUserId = String(payload?.targetUserId ?? '').trim();
          if (!targetUserId) throw new Error('targetUserId is required');
          const allowed = await canRelayCallSignal({
            senderId: user.userId,
            targetUserId,
            callId: payload?.callId,
            roomId: payload?.roomId,
          });
          if (!allowed) {
            throw new Error('Unauthorized WebRTC signaling target');
          }
          io.to(`user:${targetUserId}`).emit(event, {
            ...payload,
            fromUserId: user.userId,
            fromUsername: user.username,
            fromDisplayName: user.displayName,
          });
          respondAck(ack, { ok: true });
        } catch (err) {
          respondAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Signal failed' });
        }
      };

    socket.on(SOCKET_EVENTS.CALL_OFFER, relayWebRtcSignal(SOCKET_EVENTS.CALL_OFFER));
    socket.on(SOCKET_EVENTS.CALL_ANSWER, relayWebRtcSignal(SOCKET_EVENTS.CALL_ANSWER));
    socket.on(SOCKET_EVENTS.CALL_ICE_CANDIDATE, relayWebRtcSignal(SOCKET_EVENTS.CALL_ICE_CANDIDATE));

    socket.on(
      SOCKET_EVENTS.CALL_END,
      async (
        payload: { callId?: string; targetUserId?: string; roomId?: string },
        ack: unknown,
      ) => {
        try {
          if (payload?.callId) {
            await endCallSession(payload.callId, user.userId);
          } else if (payload?.roomId) {
            leaveRoomVoiceChannel(payload.roomId, user.userId);
          } else if (payload?.targetUserId) {
            const allowed = await canRelayCallSignal({
              senderId: user.userId,
              targetUserId: payload.targetUserId,
              roomId: payload.roomId,
            });
            if (allowed) {
              io.to(`user:${payload.targetUserId}`).emit(SOCKET_EVENTS.CALL_END, {
                fromUserId: user.userId,
              });
            }
          }
          respondAck(ack, { ok: true });
        } catch (err) {
          respondAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Call end failed' });
        }
      },
    );

    socket.on('disconnect', async () => {
      leaveAllVoiceChannelsForUser(user.userId);
      const current = (onlineSocketCounts.get(user.userId) ?? 1) - 1;
      if (current <= 0) {
        onlineSocketCounts.delete(user.userId);
        const now = new Date();
        await prisma.userProfile
          .updateMany({
            where: { userId: user.userId },
            data: { presenceStatus: 'OFFLINE', lastSeenAt: now },
          })
          .catch(() => undefined);
        await setPresenceCache(user.userId, 'OFFLINE');
        io.emit(SOCKET_EVENTS.USER_OFFLINE, {
          userId: user.userId,
          lastSeenAt: now.toISOString(),
        });
      } else {
        onlineSocketCounts.set(user.userId, current);
      }
    });
  });

  // ===========================================================================
  // Outbound Windows Media Host Remote Relay Tunnel Namespace (/host-relay)
  // ===========================================================================
  const hostRelayNs = io.of('/host-relay');
  hostRelayNs.use(async (socket, next) => {
    try {
      const hostId = String(socket.handshake.auth?.hostId ?? '').trim();
      const hostSecret = String(socket.handshake.auth?.hostSecret ?? '').trim();
      if (!hostId || !hostSecret) {
        next(new Error('Missing host credentials'));
        return;
      }
      const host = await prisma.mediaHost.findUnique({ where: { id: hostId } });
      if (!host || !host.hostSecretHash) {
        next(new Error('Unknown media host'));
        return;
      }
      const incoming = sha256Hex(hostSecret);
      if (!timingSafeEqualHex(incoming, host.hostSecretHash)) {
        next(new Error('Invalid host credentials'));
        return;
      }
      (socket.data as { hostId: string }).hostId = host.id;
      next();
    } catch (err) {
      next(new Error(err instanceof Error ? err.message : 'Host relay auth failed'));
    }
  });

  hostRelayNs.on('connection', async (socket) => {
    const hostId = (socket.data as { hostId: string }).hostId;
    registerHostRelaySocket(hostId, socket);
    await prisma.mediaHost
      .update({
        where: { id: hostId },
        data: { isOnline: true, lastHeartbeat: new Date() },
      })
      .catch(() => undefined);

    socket.on('disconnect', () => {
      unregisterHostRelaySocket(hostId, socket.id);
    });
  });

  setSocketServer(io);
  logger.info('FlickFusion Socket.IO server attached');
  return io;
}
