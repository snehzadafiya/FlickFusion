import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SOCKET_EVENTS,
  type CallSessionDto,
  type IceConfigDto,
  type VoiceParticipantStateDto,
} from '@flickfusion/shared-types';
import type { Socket } from 'socket.io-client';
import { apiClient } from '../lib/api';
import { connectWebSocket } from '../lib/socket';

export interface VoicePeerConnectionState {
  userId: string;
  connectionState: RTCPeerConnectionState | 'new';
  volume: number;
  hasRemoteAudio: boolean;
}

interface UseWebRtcVoiceOptions {
  currentUserId: string | null;
  roomId?: string | null;
}

export function useWebRtcVoice({ currentUserId, roomId = null }: UseWebRtcVoiceOptions) {
  const [iceConfig, setIceConfig] = useState<IceConfigDto | null>(null);
  const [voiceActive, setVoiceActive] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [roomParticipants, setRoomParticipants] = useState<VoiceParticipantStateDto[]>([]);
  const [peerVolumes, setPeerVolumes] = useState<Record<string, number>>({});
  const [peerStates, setPeerStates] = useState<Record<string, VoicePeerConnectionState>>({});

  const socketRef = useRef<Socket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElementsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const audioContextRef = useRef<AudioContext | null>(null);
  const activeCallIdRef = useRef<string | null>(null);
  const activeRoomIdRef = useRef<string | null>(roomId);
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }]);
  const voiceActiveRef = useRef(false);
  const speakingIntervalRef = useRef<number | null>(null);

  useEffect(() => {
    activeRoomIdRef.current = roomId;
  }, [roomId]);

  useEffect(() => {
    if (!currentUserId) return;
    apiClient.calls
      .getIceConfig()
      .then((cfg) => {
        setIceConfig(cfg);
        if (cfg.iceServers.length > 0) {
          iceServersRef.current = cfg.iceServers;
        }
      })
      .catch(() => undefined);
  }, [currentUserId]);

  const cleanupPeer = useCallback((peerUserId: string) => {
    const pc = peersRef.current.get(peerUserId);
    if (pc) {
      pc.close();
      peersRef.current.delete(peerUserId);
    }
    const audio = audioElementsRef.current.get(peerUserId);
    if (audio) {
      audio.srcObject = null;
      audio.remove();
      audioElementsRef.current.delete(peerUserId);
    }
    setPeerStates((prev) => {
      const next = { ...prev };
      delete next[peerUserId];
      return next;
    });
  }, []);

  const stopAllMedia = useCallback(() => {
    if (speakingIntervalRef.current !== null) {
      window.clearInterval(speakingIntervalRef.current);
      speakingIntervalRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => undefined);
      audioContextRef.current = null;
    }
    if (localStreamRef.current) {
      for (const t of localStreamRef.current.getTracks()) {
        t.stop();
      }
      localStreamRef.current = null;
    }
    for (const peerId of Array.from(peersRef.current.keys())) {
      cleanupPeer(peerId);
    }
    voiceActiveRef.current = false;
    activeCallIdRef.current = null;
    setVoiceActive(false);
    setIsSpeaking(false);
    setIsMuted(false);
    setVoiceStatus('idle');
  }, [cleanupPeer]);

  const ensureLocalMic = useCallback(async (): Promise<MediaStream> => {
    if (localStreamRef.current) return localStreamRef.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Browser microphone access requires HTTPS or localhost');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
    localStreamRef.current = stream;

    // Lightweight speaking indicator via Web Audio API RMS analyzer
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const ctx = new Ctx();
        audioContextRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        let prevSpeaking = false;
        speakingIntervalRef.current = window.setInterval(() => {
          const track = stream.getAudioTracks()[0];
          const mutedNow = !track || !track.enabled;
          let speaking = false;
          if (!mutedNow) {
            analyser.getByteFrequencyData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i++) sum += buf[i];
            speaking = sum / buf.length > 14;
          }
          if (speaking !== prevSpeaking) {
            prevSpeaking = speaking;
            setIsSpeaking(speaking);
            if (activeRoomIdRef.current && socketRef.current) {
              socketRef.current.emit(SOCKET_EVENTS.VOICE_SPEAKING, {
                roomId: activeRoomIdRef.current,
                isSpeaking: speaking,
              });
            }
          }
        }, 250);
      }
    } catch {
      // Ignore analyzer setup failure cleanly
    }

    return stream;
  }, []);

  const createPeerConnection = useCallback(
    async (targetUserId: string, context: { callId?: string | null; roomId?: string | null }) => {
      const existing = peersRef.current.get(targetUserId);
      if (existing && existing.connectionState !== 'closed') {
        return existing;
      }

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
      peersRef.current.set(targetUserId, pc);

      const localStream = await ensureLocalMic();
      for (const track of localStream.getAudioTracks()) {
        pc.addTrack(track, localStream);
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate && socketRef.current) {
          socketRef.current.emit(SOCKET_EVENTS.CALL_ICE_CANDIDATE, {
            targetUserId,
            ...(context.callId ? { callId: context.callId } : {}),
            ...(context.roomId ? { roomId: context.roomId } : {}),
            candidate: ev.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (ev) => {
        const remoteStream = ev.streams[0];
        if (!remoteStream) return;
        let audio = audioElementsRef.current.get(targetUserId);
        if (!audio) {
          audio = document.createElement('audio');
          audio.autoplay = true;
          audio.setAttribute('playsinline', 'true');
          audio.style.display = 'none';
          document.body.appendChild(audio);
          audioElementsRef.current.set(targetUserId, audio);
        }
        audio.srcObject = remoteStream;
        audio.volume = peerVolumes[targetUserId] ?? 1;
        void audio.play().catch(() => undefined);

        setPeerStates((prev) => ({
          ...prev,
          [targetUserId]: {
            userId: targetUserId,
            connectionState: pc.connectionState,
            volume: peerVolumes[targetUserId] ?? 1,
            hasRemoteAudio: true,
          },
        }));
      };

      pc.onconnectionstatechange = () => {
        setPeerStates((prev) => ({
          ...prev,
          [targetUserId]: {
            userId: targetUserId,
            connectionState: pc.connectionState,
            volume: prev[targetUserId]?.volume ?? 1,
            hasRemoteAudio: prev[targetUserId]?.hasRemoteAudio ?? false,
          },
        }));
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          cleanupPeer(targetUserId);
        }
      };

      return pc;
    },
    [ensureLocalMic, cleanupPeer, peerVolumes],
  );

  const sendOfferToPeer = useCallback(
    async (targetUserId: string, context: { callId?: string | null; roomId?: string | null }) => {
      const pc = await createPeerConnection(targetUserId, context);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socketRef.current?.emit(SOCKET_EVENTS.CALL_OFFER, {
        targetUserId,
        ...(context.callId ? { callId: context.callId } : {}),
        ...(context.roomId ? { roomId: context.roomId } : {}),
        sdp: offer,
      });
    },
    [createPeerConnection],
  );

  useEffect(() => {
    if (!currentUserId) return;
    let mounted = true;
    let cleanup: (() => void) | null = null;

    void connectWebSocket().then((socket) => {
      if (!mounted || !socket) return;
      socketRef.current = socket;

      const onVoiceParticipants = (payload: {
        roomId: string;
        participants: VoiceParticipantStateDto[];
      }) => {
        if (!activeRoomIdRef.current || payload.roomId !== activeRoomIdRef.current) return;
        setRoomParticipants(payload.participants);

        if (!voiceActiveRef.current) return;
        const activeIds = new Set(payload.participants.map((p) => p.userId));
        for (const peerId of Array.from(peersRef.current.keys())) {
          if (!activeIds.has(peerId)) cleanupPeer(peerId);
        }
        for (const p of payload.participants) {
          if (p.userId !== currentUserId && currentUserId < p.userId && !peersRef.current.has(p.userId)) {
            void sendOfferToPeer(p.userId, { roomId: payload.roomId }).catch(() => undefined);
          }
        }
      };

      const onOffer = async (payload: {
        fromUserId: string;
        callId?: string;
        roomId?: string;
        sdp: RTCSessionDescriptionInit;
      }) => {
        if (payload.roomId && payload.roomId !== activeRoomIdRef.current) return;
        try {
          if (payload.callId && !voiceActiveRef.current) {
            activeCallIdRef.current = payload.callId;
            voiceActiveRef.current = true;
            setVoiceActive(true);
          }
          if (!voiceActiveRef.current) return;
          const pc = await createPeerConnection(payload.fromUserId, {
            callId: payload.callId,
            roomId: payload.roomId,
          });
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit(SOCKET_EVENTS.CALL_ANSWER, {
            targetUserId: payload.fromUserId,
            ...(payload.callId ? { callId: payload.callId } : {}),
            ...(payload.roomId ? { roomId: payload.roomId } : {}),
            sdp: answer,
          });
          setVoiceStatus('connected');
        } catch (err) {
          setVoiceError(err instanceof Error ? err.message : 'Failed to handle voice offer');
        }
      };

      const onAnswer = async (payload: {
        fromUserId: string;
        sdp: RTCSessionDescriptionInit;
      }) => {
        const pc = peersRef.current.get(payload.fromUserId);
        if (!pc) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          setVoiceStatus('connected');
        } catch {
          // Ignore stale SDP answer cleanly
        }
      };

      const onIce = async (payload: {
        fromUserId: string;
        candidate: RTCIceCandidateInit;
      }) => {
        const pc = peersRef.current.get(payload.fromUserId);
        if (!pc || !payload.candidate) return;
        await pc.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(() => undefined);
      };

      const onCallState = (call: CallSessionDto) => {
        if (
          activeCallIdRef.current &&
          call.id === activeCallIdRef.current &&
          call.status === 'ACTIVE' &&
          call.initiatorId === currentUserId
        ) {
          for (const pid of call.participantIds) {
            if (pid !== currentUserId) {
              void sendOfferToPeer(pid, { callId: call.id }).catch(() => undefined);
            }
          }
        }
        if (
          activeCallIdRef.current &&
          call.id === activeCallIdRef.current &&
          (call.status === 'ENDED' || call.status === 'DECLINED' || call.status === 'MISSED')
        ) {
          stopAllMedia();
        }
      };

      const onCallEnd = (payload: { callId?: string; fromUserId?: string }) => {
        if (payload?.callId && activeCallIdRef.current === payload.callId) {
          stopAllMedia();
        } else if (payload?.fromUserId) {
          cleanupPeer(payload.fromUserId);
        }
      };

      socket.on(SOCKET_EVENTS.VOICE_PARTICIPANTS, onVoiceParticipants);
      socket.on(SOCKET_EVENTS.CALL_OFFER, onOffer);
      socket.on(SOCKET_EVENTS.CALL_ANSWER, onAnswer);
      socket.on(SOCKET_EVENTS.CALL_ICE_CANDIDATE, onIce);
      socket.on(SOCKET_EVENTS.CALL_STATE, onCallState);
      socket.on(SOCKET_EVENTS.CALL_END, onCallEnd);

      cleanup = () => {
        socket.off(SOCKET_EVENTS.VOICE_PARTICIPANTS, onVoiceParticipants);
        socket.off(SOCKET_EVENTS.CALL_OFFER, onOffer);
        socket.off(SOCKET_EVENTS.CALL_ANSWER, onAnswer);
        socket.off(SOCKET_EVENTS.CALL_ICE_CANDIDATE, onIce);
        socket.off(SOCKET_EVENTS.CALL_STATE, onCallState);
        socket.off(SOCKET_EVENTS.CALL_END, onCallEnd);
      };
    });

    return () => {
      mounted = false;
      cleanup?.();
    };
  }, [currentUserId, cleanupPeer, createPeerConnection, sendOfferToPeer, stopAllMedia]);

  useEffect(() => {
    return () => {
      if (voiceActiveRef.current && activeRoomIdRef.current && socketRef.current) {
        socketRef.current.emit(SOCKET_EVENTS.VOICE_LEAVE, { roomId: activeRoomIdRef.current });
      }
      stopAllMedia();
    };
  }, [stopAllMedia]);

  const joinRoomVoice = useCallback(async () => {
    if (!activeRoomIdRef.current || !currentUserId) return;
    setVoiceError(null);
    setVoiceStatus('connecting');
    try {
      await ensureLocalMic();
      const socket = socketRef.current ?? (await connectWebSocket());
      if (!socket) throw new Error('WebSocket unavailable');
      socketRef.current = socket;
      voiceActiveRef.current = true;
      setVoiceActive(true);
      socket.emit(
        SOCKET_EVENTS.VOICE_JOIN,
        { roomId: activeRoomIdRef.current },
        (ack?: { ok: boolean; error?: string; data?: { participants: VoiceParticipantStateDto[] } }) => {
          if (!ack?.ok) {
            setVoiceError(ack?.error || 'Could not join voice channel');
            setVoiceStatus('error');
            return;
          }
          setVoiceStatus('connected');
          const list = ack.data?.participants ?? [];
          setRoomParticipants(list);
          for (const p of list) {
            if (p.userId !== currentUserId && currentUserId < p.userId) {
              void sendOfferToPeer(p.userId, { roomId: activeRoomIdRef.current }).catch(() => undefined);
            }
          }
        },
      );
    } catch (err) {
      stopAllMedia();
      setVoiceError(err instanceof Error ? err.message : 'Microphone access failed');
      setVoiceStatus('error');
    }
  }, [currentUserId, ensureLocalMic, sendOfferToPeer, stopAllMedia]);

  const leaveRoomVoice = useCallback(() => {
    if (activeRoomIdRef.current && socketRef.current) {
      socketRef.current.emit(SOCKET_EVENTS.VOICE_LEAVE, { roomId: activeRoomIdRef.current });
    }
    stopAllMedia();
  }, [stopAllMedia]);

  const startDirectOrGroupCall = useCallback(
    async (conversationId: string, callType: 'DIRECT_VOICE' | 'GROUP_VOICE' = 'DIRECT_VOICE') => {
      setVoiceError(null);
      setVoiceStatus('connecting');
      try {
        await ensureLocalMic();
        const res = await apiClient.calls.start({ conversationId, callType });
        activeCallIdRef.current = res.call.id;
        voiceActiveRef.current = true;
        setVoiceActive(true);
        return res.call;
      } catch (err) {
        stopAllMedia();
        const msg = err instanceof Error ? err.message : 'Unable to start voice call';
        setVoiceError(msg);
        setVoiceStatus('error');
        throw err;
      }
    },
    [ensureLocalMic, stopAllMedia],
  );

  const acceptIncomingCall = useCallback(
    async (callId: string) => {
      setVoiceError(null);
      setVoiceStatus('connecting');
      try {
        await ensureLocalMic();
        const res = await apiClient.calls.accept(callId);
        activeCallIdRef.current = res.call.id;
        voiceActiveRef.current = true;
        setVoiceActive(true);
        setVoiceStatus('connected');
        return res.call;
      } catch (err) {
        stopAllMedia();
        setVoiceError(err instanceof Error ? err.message : 'Unable to join voice call');
        setVoiceStatus('error');
        throw err;
      }
    },
    [ensureLocalMic, stopAllMedia],
  );

  const endActiveCall = useCallback(async () => {
    const cId = activeCallIdRef.current;
    stopAllMedia();
    if (cId) {
      await apiClient.calls.end(cId).catch(() => undefined);
    }
  }, [stopAllMedia]);

  const toggleMute = useCallback(() => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) return;
    const nextMuted = track.enabled;
    track.enabled = !nextMuted;
    setIsMuted(nextMuted);
    if (nextMuted) setIsSpeaking(false);
    if (activeRoomIdRef.current && socketRef.current) {
      socketRef.current.emit(SOCKET_EVENTS.VOICE_MUTE, {
        roomId: activeRoomIdRef.current,
        isMuted: nextMuted,
      });
    }
  }, []);

  const setParticipantVolume = useCallback((peerUserId: string, volume: number) => {
    const clamped = Math.max(0, Math.min(1, volume));
    setPeerVolumes((prev) => ({ ...prev, [peerUserId]: clamped }));
    const audio = audioElementsRef.current.get(peerUserId);
    if (audio) {
      audio.volume = clamped;
    }
  }, []);

  return {
    iceConfig,
    voiceActive,
    isMuted,
    isSpeaking,
    voiceStatus,
    voiceError,
    roomParticipants,
    peerStates,
    peerVolumes,
    joinRoomVoice,
    leaveRoomVoice,
    startDirectOrGroupCall,
    acceptIncomingCall,
    endActiveCall,
    toggleMute,
    setParticipantVolume,
  };
}
