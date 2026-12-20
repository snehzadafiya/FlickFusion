import { useCallback, useEffect, useRef, useState } from 'react';
import { NativeModules } from 'react-native';
import {
  SOCKET_EVENTS,
  type CallSessionDto,
  type IceConfigDto,
  type VoiceParticipantStateDto,
} from '@flickfusion/shared-types';
import type { Socket } from 'socket.io-client';
import { mobileApiClient } from './api';
import { connectMobileSocket } from './socket';

interface NativeWebRtcBindings {
  RTCPeerConnection: new (config: { iceServers: unknown[] }) => NativePeerConnection;
  RTCSessionDescription: new (init: unknown) => unknown;
  RTCIceCandidate: new (init: unknown) => unknown;
  mediaDevices: {
    getUserMedia: (constraints: { audio: boolean; video: boolean }) => Promise<NativeMediaStream>;
  };
}

interface NativeAudioTrack {
  enabled: boolean;
  stop: () => void;
}

interface NativeMediaStream {
  getAudioTracks: () => NativeAudioTrack[];
  getTracks: () => NativeAudioTrack[];
}

interface NativePeerConnection {
  addTrack: (track: NativeAudioTrack, stream: NativeMediaStream) => void;
  createOffer: () => Promise<unknown>;
  createAnswer: () => Promise<unknown>;
  setLocalDescription: (desc: unknown) => Promise<void>;
  setRemoteDescription: (desc: unknown) => Promise<void>;
  addIceCandidate: (cand: unknown) => Promise<void>;
  close: () => void;
  onicecandidate: ((event: { candidate?: unknown }) => void) | null;
}

export function hasNativeWebRtcSupport(): boolean {
  return Boolean((NativeModules as Record<string, unknown> | undefined)?.WebRTCModule);
}

function getNativeWebRtcBindings(): NativeWebRtcBindings | null {
  if (!hasNativeWebRtcSupport()) return null;
  try {
    // Dynamically required so Expo Go never crashes importing native WebRTC modules.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-webrtc') as NativeWebRtcBindings;
  } catch {
    return null;
  }
}

export function useMobileVoice({
  currentUserId,
  roomId = null,
}: {
  currentUserId: string | null;
  roomId?: string | null;
}) {
  const [iceConfig, setIceConfig] = useState<IceConfigDto | null>(null);
  const [voiceActive, setVoiceActive] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [roomParticipants, setRoomParticipants] = useState<VoiceParticipantStateDto[]>([]);
  const [activeCall, setActiveCall] = useState<CallSessionDto | null>(null);
  const nativeAudioSupported = hasNativeWebRtcSupport();

  const socketRef = useRef<Socket | null>(null);
  const localStreamRef = useRef<NativeMediaStream | null>(null);
  const peersRef = useRef<Map<string, NativePeerConnection>>(new Map());
  const activeCallIdRef = useRef<string | null>(null);
  const activeRoomIdRef = useRef<string | null>(roomId);
  const iceServersRef = useRef<unknown[]>([{ urls: 'stun:stun.l.google.com:19302' }]);

  useEffect(() => {
    activeRoomIdRef.current = roomId;
  }, [roomId]);

  useEffect(() => {
    if (!currentUserId) return;
    mobileApiClient.calls
      .getIceConfig()
      .then((cfg) => {
        setIceConfig(cfg);
        if (cfg.iceServers.length > 0) {
          iceServersRef.current = cfg.iceServers;
        }
      })
      .catch(() => undefined);
  }, [currentUserId]);

  const stopMedia = useCallback(() => {
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    for (const pc of peersRef.current.values()) {
      pc.close();
    }
    peersRef.current.clear();
  }, []);

  const ensureNativeMic = useCallback(async (): Promise<boolean> => {
    const rtc = getNativeWebRtcBindings();
    if (!rtc) {
      setVoiceError(
        'Voice signaling active. Full bidirectional WebRTC audio runs in the EAS Custom Dev Build.',
      );
      return false;
    }
    if (!localStreamRef.current) {
      localStreamRef.current = await rtc.mediaDevices.getUserMedia({ audio: true, video: false });
    }
    setVoiceError(null);
    return true;
  }, []);

  const createPeerConnection = useCallback(
    async (targetUserId: string, context: { callId?: string; roomId?: string }) => {
      const rtc = getNativeWebRtcBindings();
      if (!rtc || !socketRef.current) return null;

      const existing = peersRef.current.get(targetUserId);
      if (existing) return existing;

      const pc = new rtc.RTCPeerConnection({ iceServers: iceServersRef.current });
      const stream = localStreamRef.current;
      if (stream) {
        for (const track of stream.getAudioTracks()) {
          pc.addTrack(track, stream);
        }
      }

      pc.onicecandidate = (ev) => {
        if (!ev.candidate || !socketRef.current) return;
        socketRef.current.emit(SOCKET_EVENTS.CALL_ICE_CANDIDATE, {
          targetUserId,
          candidate: ev.candidate,
          ...(context.callId ? { callId: context.callId } : {}),
          ...(context.roomId ? { roomId: context.roomId } : {}),
        });
      };

      peersRef.current.set(targetUserId, pc);
      return pc;
    },
    [],
  );

  useEffect(() => {
    if (!currentUserId) return;
    let active = true;
    let cleanupSocket: (() => void) | null = null;

    void connectMobileSocket().then((socket) => {
      if (!active || !socket) return;
      socketRef.current = socket;

      const onParticipants = (payload: {
        roomId: string;
        participants: VoiceParticipantStateDto[];
      }) => {
        if (payload.roomId === activeRoomIdRef.current) {
          setRoomParticipants(payload.participants);
        }
      };

      const handleCallUpdate = (call: CallSessionDto) => {
        if (!call?.id) return;
        if (['ENDED', 'DECLINED', 'MISSED'].includes(call.status)) {
          if (activeCallIdRef.current === call.id) {
            activeCallIdRef.current = null;
            setActiveCall(null);
            setVoiceActive(false);
            stopMedia();
          }
        } else {
          activeCallIdRef.current = call.id;
          setActiveCall(call);
        }
      };

      const onCallEnd = (payload: { callId?: string }) => {
        if (payload?.callId && activeCallIdRef.current === payload.callId) {
          activeCallIdRef.current = null;
          setActiveCall(null);
          setVoiceActive(false);
          stopMedia();
        }
      };

      const onOffer = async (payload: {
        fromUserId: string;
        sdp: unknown;
        callId?: string;
        roomId?: string;
      }) => {
        const rtc = getNativeWebRtcBindings();
        if (!rtc) return;
        await ensureNativeMic().catch(() => false);
        const pc = await createPeerConnection(payload.fromUserId, {
          callId: payload.callId,
          roomId: payload.roomId,
        });
        if (!pc) return;
        await pc.setRemoteDescription(new rtc.RTCSessionDescription(payload.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit(SOCKET_EVENTS.CALL_ANSWER, {
          targetUserId: payload.fromUserId,
          sdp: answer,
          ...(payload.callId ? { callId: payload.callId } : {}),
          ...(payload.roomId ? { roomId: payload.roomId } : {}),
        });
      };

      const onAnswer = async (payload: { fromUserId: string; sdp: unknown }) => {
        const rtc = getNativeWebRtcBindings();
        const pc = peersRef.current.get(payload.fromUserId);
        if (!rtc || !pc) return;
        await pc.setRemoteDescription(new rtc.RTCSessionDescription(payload.sdp));
      };

      const onIce = async (payload: { fromUserId: string; candidate: unknown }) => {
        const rtc = getNativeWebRtcBindings();
        const pc = peersRef.current.get(payload.fromUserId);
        if (!rtc || !pc || !payload.candidate) return;
        await pc.addIceCandidate(new rtc.RTCIceCandidate(payload.candidate)).catch(() => undefined);
      };

      socket.on(SOCKET_EVENTS.VOICE_PARTICIPANTS, onParticipants);
      socket.on(SOCKET_EVENTS.CALL_INVITE, handleCallUpdate);
      socket.on(SOCKET_EVENTS.CALL_STATE, handleCallUpdate);
      socket.on(SOCKET_EVENTS.CALL_END, onCallEnd);
      socket.on(SOCKET_EVENTS.CALL_OFFER, onOffer);
      socket.on(SOCKET_EVENTS.CALL_ANSWER, onAnswer);
      socket.on(SOCKET_EVENTS.CALL_ICE_CANDIDATE, onIce);

      cleanupSocket = () => {
        socket.off(SOCKET_EVENTS.VOICE_PARTICIPANTS, onParticipants);
        socket.off(SOCKET_EVENTS.CALL_INVITE, handleCallUpdate);
        socket.off(SOCKET_EVENTS.CALL_STATE, handleCallUpdate);
        socket.off(SOCKET_EVENTS.CALL_END, onCallEnd);
        socket.off(SOCKET_EVENTS.CALL_OFFER, onOffer);
        socket.off(SOCKET_EVENTS.CALL_ANSWER, onAnswer);
        socket.off(SOCKET_EVENTS.CALL_ICE_CANDIDATE, onIce);
      };
    });

    return () => {
      active = false;
      cleanupSocket?.();
      stopMedia();
    };
  }, [currentUserId, createPeerConnection, ensureNativeMic, stopMedia]);

  const joinRoomVoice = useCallback(async () => {
    if (!roomId) return;
    const socket = socketRef.current ?? (await connectMobileSocket());
    if (!socket) return;
    socketRef.current = socket;

    const hasMic = await ensureNativeMic().catch(() => false);
    setVoiceActive(true);

    socket.emit(
      SOCKET_EVENTS.VOICE_JOIN,
      { roomId },
      async (ack?: { ok?: boolean; data?: { participants?: VoiceParticipantStateDto[] } }) => {
        const list = ack?.data?.participants ?? [];
        setRoomParticipants(list);
        if (!hasMic) return;
        for (const p of list) {
          if (p.userId === currentUserId) continue;
          const pc = await createPeerConnection(p.userId, { roomId });
          if (!pc) continue;
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit(SOCKET_EVENTS.CALL_OFFER, {
            targetUserId: p.userId,
            roomId,
            sdp: offer,
          });
        }
      },
    );
  }, [roomId, currentUserId, ensureNativeMic, createPeerConnection]);

  const leaveRoomVoice = useCallback(() => {
    if (roomId && socketRef.current) {
      socketRef.current.emit(SOCKET_EVENTS.VOICE_LEAVE, { roomId });
    }
    setVoiceActive(false);
    setIsMuted(false);
    stopMedia();
  }, [roomId, stopMedia]);

  const toggleMute = useCallback(() => {
    const nextMuted = !isMuted;
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (track) {
      track.enabled = !nextMuted;
    }
    setIsMuted(nextMuted);
    if (roomId && socketRef.current) {
      socketRef.current.emit(SOCKET_EVENTS.VOICE_MUTE, { roomId, isMuted: nextMuted });
    }
  }, [isMuted, roomId]);

  const startConversationCall = useCallback(
    async (conversationId: string, callType: 'DIRECT_VOICE' | 'GROUP_VOICE') => {
      await ensureNativeMic().catch(() => false);
      const res = await mobileApiClient.calls.start({ conversationId, callType });
      activeCallIdRef.current = res.call.id;
      setActiveCall(res.call);
      setVoiceActive(true);
      return res.call;
    },
    [ensureNativeMic],
  );

  const acceptCall = useCallback(
    async (callId: string) => {
      await ensureNativeMic().catch(() => false);
      const res = await mobileApiClient.calls.accept(callId);
      activeCallIdRef.current = res.call.id;
      setActiveCall(res.call);
      setVoiceActive(true);
      if (socketRef.current) {
        for (const pId of res.call.participantIds) {
          if (pId === currentUserId) continue;
          const pc = await createPeerConnection(pId, { callId: res.call.id });
          if (!pc) continue;
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socketRef.current.emit(SOCKET_EVENTS.CALL_OFFER, {
            targetUserId: pId,
            callId: res.call.id,
            sdp: offer,
          });
        }
      }
    },
    [currentUserId, ensureNativeMic, createPeerConnection],
  );

  const declineCall = useCallback(async (callId: string) => {
    await mobileApiClient.calls.decline(callId).catch(() => undefined);
    setActiveCall(null);
  }, []);

  const endCall = useCallback(async () => {
    const cId = activeCallIdRef.current;
    stopMedia();
    setVoiceActive(false);
    setActiveCall(null);
    activeCallIdRef.current = null;
    if (cId) {
      await mobileApiClient.calls.end(cId).catch(() => undefined);
    }
  }, [stopMedia]);

  return {
    iceConfig,
    voiceActive,
    isMuted,
    voiceError,
    nativeAudioSupported,
    roomParticipants,
    activeCall,
    joinRoomVoice,
    leaveRoomVoice,
    toggleMute,
    startConversationCall,
    acceptCall,
    declineCall,
    endCall,
  };
}
