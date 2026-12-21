import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlickFusionApiError } from '@flickfusion/api-client';
import {
  computeDriftCorrection,
  parseSubtitleCues,
  projectPlaybackPosition,
  type SubtitleCue,
} from '@flickfusion/config';
import {
  SOCKET_EVENTS,
  type MediaItemDto,
  type MessageDto,
  type RoomSocketSyncPayload,
  type StreamAccessDto,
  type WatchRoomDto,
} from '@flickfusion/shared-types';
import type { Socket } from 'socket.io-client';
import { MobileAiDrawer } from '../../src/components/MobileAiDrawer';
import { mobileApiClient, resolveMobileAssetUrl } from '../../src/lib/api';
import {
  connectMobileSocket,
  getMobileClockOffsetMs,
  syncMobileClock,
} from '../../src/lib/socket';
import { useMobileVoice } from '../../src/lib/voiceEngine';
import { useMobileAuthStore } from '../../src/store/authStore';

const MOBILE_REACTIONS = ['🔥', '😂', '❤️', '😮', '👏'] as const;

interface RoomSyncedPlayerProps {
  playableUrl: string;
  isHost: boolean;
  compact?: boolean;
  videoViewRef: React.RefObject<VideoView | null>;
  activeCueText?: string | null;
  isApplyingRemoteSyncRef: React.RefObject<boolean>;
  onPlayerReady: (player: VideoPlayer | null) => void;
  onStatusChange: (status: 'idle' | 'loading' | 'readyToPlay' | 'error') => void;
  onSyncTrigger: (player: VideoPlayer) => void;
  onHostPlaybackEvent?: (kind: 'play' | 'pause' | 'seek' | 'rate', value: number) => void;
  onStreamError: (message: string | null) => void;
}

function RoomSyncedPlayer({
  playableUrl,
  isHost,
  compact = false,
  videoViewRef,
  activeCueText,
  isApplyingRemoteSyncRef,
  onPlayerReady,
  onStatusChange,
  onSyncTrigger,
  onHostPlaybackEvent,
  onStreamError,
}: RoomSyncedPlayerProps) {
  const [playerStatus, setPlayerStatus] = useState<'idle' | 'loading' | 'readyToPlay' | 'error'>(
    'loading',
  );
  const isHostPropRef = useRef(isHost);
  const onHostPlaybackEventRef = useRef(onHostPlaybackEvent);

  useEffect(() => {
    isHostPropRef.current = isHost;
    onHostPlaybackEventRef.current = onHostPlaybackEvent;
  }, [isHost, onHostPlaybackEvent]);

  const player = useVideoPlayer(playableUrl, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.5;
  });

  useEffect(() => {
    onPlayerReady(player);
    setPlayerStatus('loading');
    onStatusChange('loading');

    let ready = false;
    let lastReportedTime = typeof player.currentTime === 'number' ? player.currentTime : 0;
    let lastTickMs = Date.now();
    let suppressSeekUntilMs = 0;
    let lastEndPauseAt = 0;
    let seekDebounceTimer: ReturnType<typeof setTimeout> | null = null;

    const getFiniteCurrentTime = () =>
      typeof player.currentTime === 'number' && Number.isFinite(player.currentTime)
        ? player.currentTime
        : 0;

    const statusSub = player.addListener('statusChange', ({ status, error }) => {
      setPlayerStatus(status);
      onStatusChange(status);
      if (status === 'readyToPlay') {
        ready = true;
        suppressSeekUntilMs = Date.now() + 600;
        lastReportedTime = getFiniteCurrentTime();
        lastTickMs = Date.now();
        onStreamError(null);
        onSyncTrigger(player);
        lastReportedTime = getFiniteCurrentTime();
      } else {
        ready = false;
        if (status === 'error') {
          onStreamError(
            error?.message ||
              'Unable to stream this video from host. Verify the laptop host is running on the same Wi-Fi.',
          );
        }
      }
    });

    // Forward native ExoPlayer Play/Pause controls used by the host to all room viewers.
    const playingSub = player.addListener('playingChange', ({ isPlaying, oldIsPlaying }) => {
      if (!isHostPropRef.current || !ready || isApplyingRemoteSyncRef.current) return;
      if (oldIsPlaying !== undefined && isPlaying === oldIsPlaying) return;
      if (!isPlaying && Date.now() - lastEndPauseAt < 400) return;

      const pos = getFiniteCurrentTime();
      lastReportedTime = pos;
      lastTickMs = Date.now();
      onHostPlaybackEventRef.current?.(isPlaying ? 'play' : 'pause', pos);
    });

    const rateSub = player.addListener('playbackRateChange', ({ playbackRate, oldPlaybackRate }) => {
      if (!isHostPropRef.current || !ready || isApplyingRemoteSyncRef.current) return;
      if (oldPlaybackRate !== undefined && Math.abs(playbackRate - oldPlaybackRate) < 0.01) return;
      onHostPlaybackEventRef.current?.('rate', playbackRate);
    });

    const playToEndSub = player.addListener('playToEnd', () => {
      if (!isHostPropRef.current || isApplyingRemoteSyncRef.current) return;
      lastEndPauseAt = Date.now();
      const endPos =
        typeof player.duration === 'number' && Number.isFinite(player.duration) && player.duration > 0
          ? player.duration
          : getFiniteCurrentTime();
      lastReportedTime = endPos;
      lastTickMs = lastEndPauseAt;
      onHostPlaybackEventRef.current?.('pause', endPos);
    });

    // Detect host timeline scrubs via delta anomalies while ignoring normal continuous playback.
    const timeSub = player.addListener('timeUpdate', ({ currentTime }) => {
      const now = Date.now();
      const elapsedSec = lastTickMs > 0 ? Math.max(0.05, (now - lastTickMs) / 1000) : 0.5;
      const rate = player.playbackRate > 0 ? player.playbackRate : 1;
      const expectedDelta = player.playing ? elapsedSec * rate : 0;
      const jump = Math.abs(currentTime - lastReportedTime - expectedDelta);
      lastReportedTime = currentTime;
      lastTickMs = now;

      if (!isHostPropRef.current || !ready || isApplyingRemoteSyncRef.current || now < suppressSeekUntilMs) {
        return;
      }

      const threshold = player.playing ? 1.8 : 0.6;
      if (jump > threshold) {
        if (seekDebounceTimer !== null) clearTimeout(seekDebounceTimer);
        seekDebounceTimer = setTimeout(() => {
          seekDebounceTimer = null;
          if (!isApplyingRemoteSyncRef.current) {
            onHostPlaybackEventRef.current?.('seek', getFiniteCurrentTime());
          }
        }, 200);
      }
    });

    return () => {
      if (seekDebounceTimer !== null) clearTimeout(seekDebounceTimer);
      statusSub.remove();
      playingSub.remove();
      rateSub.remove();
      playToEndSub.remove();
      timeSub.remove();
      onStatusChange('loading');
      onPlayerReady(null);
    };
  }, [
    player,
    isApplyingRemoteSyncRef,
    onPlayerReady,
    onStatusChange,
    onSyncTrigger,
    onStreamError,
  ]);

  return (
    <View style={{ position: 'relative', backgroundColor: '#000000' }}>
      <VideoView
        ref={videoViewRef}
        player={player}
        style={compact ? { width: '100%', height: 112 } : { width: '100%', aspectRatio: 16 / 9 }}
        nativeControls={isHost}
        allowsPictureInPicture
        contentFit="contain"
      />
      {playerStatus === 'loading' && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 10,
            left: 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            borderRadius: 999,
            backgroundColor: 'rgba(11,13,23,0.8)',
            paddingHorizontal: 10,
            paddingVertical: 4,
          }}
        >
          <ActivityIndicator size="small" color="#A855F7" />
          <Text style={{ fontSize: 11, color: '#F8FAFC' }}>Loading stream...</Text>
        </View>
      )}
      {activeCueText && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: 14,
            left: 12,
            right: 12,
            alignItems: 'center',
          }}
        >
          <Text
            style={{
              backgroundColor: 'rgba(11,13,23,0.84)',
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 4,
              textAlign: 'center',
              fontSize: 13,
              fontWeight: '600',
              color: '#FFFFFF',
            }}
          >
            {activeCueText}
          </Text>
        </View>
      )}
    </View>
  );
}

export default function MobileWatchRoomScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const routerRef = useRef(router);
  const user = useMobileAuthStore((s) => s.user);
  const videoViewRef = useRef<VideoView | null>(null);
  const playerRef = useRef<VideoPlayer | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const latestSyncRef = useRef<RoomSocketSyncPayload | null>(null);
  const playableUrlRef = useRef<string>('');
  const roomMediaIdRef = useRef<string | null>(null);
  const playerStatusRef = useRef<'idle' | 'loading' | 'readyToPlay' | 'error'>('loading');
  const lastPeriodicSeekAtRef = useRef<number>(0);
  const lastLocalHostControlAtRef = useRef<number>(0);
  const lastAppliedSeqRef = useRef<number>(0);
  const applyingRemoteSyncRef = useRef<boolean>(false);
  const applyingRemoteSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [room, setRoom] = useState<WatchRoomDto | null>(null);
  const [compactPlayer, setCompactPlayer] = useState(false);
  const [stream, setStream] = useState<StreamAccessDto | null>(null);
  const [useRelayStream, setUseRelayStream] = useState(false);
  const [myLibrary, setMyLibrary] = useState<MediaItemDto[]>([]);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [tab, setTab] = useState<'chat' | 'participants' | 'ai'>('chat');
  const [chatInput, setChatInput] = useState('');
  const [lastBurst, setLastBurst] = useState<string | null>(null);
  const [isLandscape, setIsLandscape] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [activeSubId, setActiveSubId] = useState<string>('off');
  const [subCues, setSubCues] = useState<SubtitleCue[]>([]);
  const [currentSec, setCurrentSec] = useState(0);

  const {
    voiceActive,
    isMuted,
    voiceError,
    nativeAudioSupported,
    roomParticipants: voiceParticipants,
    joinRoomVoice,
    leaveRoomVoice,
    toggleMute,
  } = useMobileVoice({
    currentUserId: user?.id ?? null,
    roomId: id ?? null,
  });

  const isHost = room?.hostId === user?.id;
  const isHostRef = useRef(isHost);

  useEffect(() => {
    routerRef.current = router;
    isHostRef.current = isHost;
  }, [router, isHost]);

  const playableUrl = useMemo(() => {
    if (!stream) return '';
    if (useRelayStream && stream.remoteRelayUrl) {
      return resolveMobileAssetUrl(stream.remoteRelayUrl) ?? stream.remoteRelayUrl;
    }
    return resolveMobileAssetUrl(stream.streamUrl) ?? stream.streamUrl;
  }, [stream, useRelayStream]);

  const availableSubtitles = useMemo(
    () => stream?.subtitles ?? room?.media?.subtitles ?? [],
    [stream?.subtitles, room?.media?.subtitles],
  );

  useEffect(() => {
    if (availableSubtitles.length === 0) {
      setActiveSubId('off');
      setSubCues([]);
      return;
    }
    setActiveSubId((prev) => {
      if (prev === 'off') {
        const preferred = availableSubtitles.find((s) => s.isDefault) ?? availableSubtitles[0];
        return preferred?.id ?? 'off';
      }
      if (availableSubtitles.some((s) => s.id === prev)) return prev;
      return availableSubtitles[0]?.id ?? 'off';
    });
  }, [availableSubtitles]);

  useEffect(() => {
    if (activeSubId === 'off') {
      setSubCues([]);
      return;
    }
    const track = availableSubtitles.find((s) => s.id === activeSubId);
    const subUrl = track ? resolveMobileAssetUrl(track.fileUrl) : null;
    if (!subUrl) {
      setSubCues([]);
      return;
    }
    let cancelled = false;
    void fetch(subUrl)
      .then((res) => (res.ok ? res.text() : ''))
      .then((txt) => {
        if (!cancelled && txt) {
          setSubCues(parseSubtitleCues(txt));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeSubId, availableSubtitles]);

  useEffect(() => {
    const timer = setInterval(() => {
      const pos = playerRef.current?.currentTime;
      if (typeof pos === 'number' && Number.isFinite(pos)) {
        setCurrentSec(pos);
      }
    }, 350);
    return () => clearInterval(timer);
  }, []);

  const activeCueText = useMemo(() => {
    if (subCues.length === 0) return null;
    return subCues.find((c) => currentSec >= c.startSec && currentSec <= c.endSec)?.text ?? null;
  }, [subCues, currentSec]);

  useEffect(() => {
    playableUrlRef.current = playableUrl;
  }, [playableUrl]);

  useEffect(() => {
    roomMediaIdRef.current = room?.mediaId ?? null;
  }, [room?.mediaId]);

  const handlePlayerStatusChange = useCallback(
    (status: 'idle' | 'loading' | 'readyToPlay' | 'error') => {
      playerStatusRef.current = status;
    },
    [],
  );

  const markApplyingRemoteSync = useCallback((durationMs = 450) => {
    applyingRemoteSyncRef.current = true;
    if (applyingRemoteSyncTimerRef.current !== null) {
      clearTimeout(applyingRemoteSyncTimerRef.current);
    }
    applyingRemoteSyncTimerRef.current = setTimeout(() => {
      applyingRemoteSyncRef.current = false;
      applyingRemoteSyncTimerRef.current = null;
    }, durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (applyingRemoteSyncTimerRef.current !== null) {
        clearTimeout(applyingRemoteSyncTimerRef.current);
      }
    };
  }, []);

  const applySyncToPlayer = useCallback(
    (targetPlayer: VideoPlayer | null, sync: RoomSocketSyncPayload | null, forceSeek = false) => {
      if (sync) {
        latestSyncRef.current = sync;
      }
      const activeSync = sync ?? latestSyncRef.current;
      if (
        !targetPlayer ||
        !activeSync ||
        !playableUrlRef.current ||
        playerStatusRef.current !== 'readyToPlay'
      ) {
        return;
      }

      const nowMs = Date.now();
      if (isHostRef.current && nowMs - lastLocalHostControlAtRef.current < 2500) {
        lastAppliedSeqRef.current = activeSync.sequence;
        return;
      }

      const seqChanged = activeSync.sequence !== lastAppliedSeqRef.current;
      const isAuthoritativeChange = forceSeek || seqChanged;
      const nowServerMs = nowMs + getMobileClockOffsetMs();
      const rawTargetPos = projectPlaybackPosition(activeSync, nowServerMs);
      const duration =
        typeof targetPlayer.duration === 'number' && Number.isFinite(targetPlayer.duration) && targetPlayer.duration > 0
          ? targetPlayer.duration
          : 0;
      const targetPos = duration > 0 ? Math.min(duration, rawTargetPos) : rawTargetPos;
      const atEndOfMedia = duration > 0 && targetPos >= duration - 0.25;
      const tolerance = isAuthoritativeChange ? 0.45 : 1.5;
      const drift = computeDriftCorrection(
        targetPlayer.currentTime || 0,
        targetPos,
        tolerance,
      );

      const willSeek =
        drift.action === 'seek' &&
        (isAuthoritativeChange || nowMs - lastPeriodicSeekAtRef.current >= 4500);
      const targetRate = activeSync.playbackRate > 0 ? activeSync.playbackRate : 1;
      const willChangeRate = Math.abs((targetPlayer.playbackRate || 1) - targetRate) > 0.01;
      const desiredPlaying = activeSync.isPlaying && !atEndOfMedia;
      const willChangePlaying = desiredPlaying !== Boolean(targetPlayer.playing);

      if (willSeek || willChangeRate || willChangePlaying) {
        markApplyingRemoteSync(450);
      }

      if (willSeek) {
        targetPlayer.currentTime = targetPos;
        lastPeriodicSeekAtRef.current = nowMs;
      }

      if (willChangeRate) {
        targetPlayer.playbackRate = targetRate;
      }

      if (desiredPlaying) {
        if (!targetPlayer.playing) {
          targetPlayer.play();
        }
      } else if (targetPlayer.playing) {
        targetPlayer.pause();
      }

      lastAppliedSeqRef.current = activeSync.sequence;
    },
    [markApplyingRemoteSync],
  );

  const applySyncPayload = useCallback(
    (sync: RoomSocketSyncPayload, forceSeek = false) => {
      applySyncToPlayer(playerRef.current, sync, forceSeek);
    },
    [applySyncToPlayer],
  );

  const handlePlayerReady = useCallback((p: VideoPlayer | null) => {
    playerRef.current = p;
  }, []);

  const handleSyncTrigger = useCallback(
    (p: VideoPlayer) => {
      applySyncToPlayer(p, latestSyncRef.current, true);
    },
    [applySyncToPlayer],
  );

  const loadStream = useCallback(async () => {
    if (!id) return;
    try {
      const access = await mobileApiClient.rooms.getStreamAccess(id);
      setStream(access);
      setStatusMsg(null);
    } catch (err) {
      setStream(null);
      setStatusMsg(
        err instanceof FlickFusionApiError ? err.message : 'Host has not picked a video yet',
      );
    }
  }, [id]);

  useEffect(() => {
    if (!id || !user) return;
    let active = true;
    setLoading(true);
    void (async () => {
      try {
        const existing = await mobileApiClient.rooms.get(id).then((r) => r.room).catch(() => null);
        const fetched =
          existing && existing.participants.some((p) => p.userId === user.id)
            ? existing
            : await mobileApiClient.rooms.join(id).then((r) => r.room);
        if (!active) return;
        setRoom(fetched);
        if (fetched.playbackState) {
          latestSyncRef.current = {
            ...fetched.playbackState,
            roomId: fetched.id,
            mediaId: fetched.mediaId,
          };
        }

        if (fetched.conversationId) {
          const msgRes = await mobileApiClient.messages.list(fetched.conversationId, { limit: 60 });
          if (active) setMessages(msgRes.messages);
        }

        const libRes = await mobileApiClient.media.list({ includeSamples: true, pageSize: 20 });
        if (active) setMyLibrary(libRes.items);

        if (fetched.mediaId) {
          await loadStream();
        }
      } catch (err) {
        if (active) {
          setStatusMsg(err instanceof FlickFusionApiError ? err.message : 'Unable to enter room');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(
        () => undefined,
      );
    };
  }, [id, user, loadStream]);

  useEffect(() => {
    if (!room?.id) return;
    let mounted = true;
    let cleanupRoomSocket: (() => void) | null = null;

    void connectMobileSocket().then(async (socket) => {
      if (!mounted || !socket) return;
      socketRef.current = socket;

      await syncMobileClock(socket);
      const joinRoomAndSync = () => {
        socket.emit(SOCKET_EVENTS.ROOM_JOIN, { roomId: room.id });
        if (room.conversationId) {
          void mobileApiClient.messages
            .list(room.conversationId, { limit: 60 })
            .then((res) => {
              if (mounted) setMessages(res.messages);
            })
            .catch(() => undefined);
        }
      };

      joinRoomAndSync();

      const onRoomState = (payload: {
        room: WatchRoomDto;
        playbackState: WatchRoomDto['playbackState'];
      }) => {
        if (payload.room?.id !== room.id) return;
        setRoom(payload.room);
        if (payload.room.mediaId && !playableUrlRef.current) {
          void loadStream();
        }
        if (payload.playbackState) {
          applySyncPayload(
            { ...payload.playbackState, roomId: room.id, mediaId: payload.room.mediaId },
            true,
          );
        }
      };

      const onVideoSync = (payload: RoomSocketSyncPayload) => {
        if (payload.roomId === room.id) {
          applySyncPayload(payload, true);
        }
      };

      const onVideoChange = (payload: RoomSocketSyncPayload) => {
        if (payload.roomId === room.id) {
          void loadStream();
          applySyncPayload(payload, true);
        }
      };

      const onRoomUpdated = (payload: { room: WatchRoomDto }) => {
        if (payload.room?.id === room.id) {
          const prevMediaId = roomMediaIdRef.current;
          setRoom(payload.room);
          if (payload.room.mediaId && payload.room.mediaId !== prevMediaId) {
            void loadStream();
          }
        }
      };

      const onRoomClosed = (payload: { roomId: string }) => {
        if (payload.roomId === room.id) routerRef.current.replace('/(tabs)/rooms');
      };

      const onRoomKicked = (payload: { roomId: string }) => {
        if (payload.roomId === room.id) routerRef.current.replace('/(tabs)/rooms');
      };

      const onRoomChat = (msg: MessageDto) => {
        if (msg.conversationId === room.conversationId) {
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        }
      };

      const onReaction = (payload: { roomId: string; emoji: string; username: string }) => {
        if (payload.roomId === room.id) {
          setLastBurst(`${payload.emoji} @${payload.username}`);
          setTimeout(() => setLastBurst(null), 2200);
        }
      };

      socket.on('connect', joinRoomAndSync);
      socket.on(SOCKET_EVENTS.ROOM_STATE, onRoomState);
      socket.on(SOCKET_EVENTS.VIDEO_SYNC, onVideoSync);
      socket.on(SOCKET_EVENTS.VIDEO_CHANGE, onVideoChange);
      socket.on(SOCKET_EVENTS.ROOM_UPDATED, onRoomUpdated);
      socket.on(SOCKET_EVENTS.ROOM_CLOSED, onRoomClosed);
      socket.on(SOCKET_EVENTS.ROOM_KICKED, onRoomKicked);
      socket.on(SOCKET_EVENTS.CHAT_MESSAGE, onRoomChat);
      socket.on(SOCKET_EVENTS.ROOM_REACTION, onReaction);

      cleanupRoomSocket = () => {
        socket.emit(SOCKET_EVENTS.ROOM_LEAVE, { roomId: room.id });
        socket.off('connect', joinRoomAndSync);
        socket.off(SOCKET_EVENTS.ROOM_STATE, onRoomState);
        socket.off(SOCKET_EVENTS.VIDEO_SYNC, onVideoSync);
        socket.off(SOCKET_EVENTS.VIDEO_CHANGE, onVideoChange);
        socket.off(SOCKET_EVENTS.ROOM_UPDATED, onRoomUpdated);
        socket.off(SOCKET_EVENTS.ROOM_CLOSED, onRoomClosed);
        socket.off(SOCKET_EVENTS.ROOM_KICKED, onRoomKicked);
        socket.off(SOCKET_EVENTS.CHAT_MESSAGE, onRoomChat);
        socket.off(SOCKET_EVENTS.ROOM_REACTION, onReaction);
      };
    });

    const driftTimer = setInterval(() => {
      if (!isHost && latestSyncRef.current) {
        applySyncPayload(latestSyncRef.current, false);
      }
    }, 3000);

    return () => {
      mounted = false;
      clearInterval(driftTimer);
      cleanupRoomSocket?.();
    };
  }, [room?.id, room?.conversationId, isHost, applySyncPayload, loadStream]);

  const emitHostControl = useCallback(
    (event: string, data: Record<string, unknown>) => {
      if (!isHostRef.current) return;
      lastLocalHostControlAtRef.current = Date.now();
      socketRef.current?.emit(event, {
        roomId: id,
        eventId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ...data,
      });
    },
    [id],
  );

  const handleHostPlaybackEvent = useCallback(
    (kind: 'play' | 'pause' | 'seek' | 'rate', value: number) => {
      switch (kind) {
        case 'play':
          emitHostControl(SOCKET_EVENTS.VIDEO_PLAY, { positionSec: value });
          break;
        case 'pause':
          emitHostControl(SOCKET_EVENTS.VIDEO_PAUSE, { positionSec: value });
          break;
        case 'seek':
          emitHostControl(SOCKET_EVENTS.VIDEO_SEEK, { positionSec: value });
          break;
        case 'rate':
          emitHostControl(SOCKET_EVENTS.VIDEO_RATE, { playbackRate: value });
          break;
      }
    },
    [emitHostControl],
  );

  const handleQuickHostAction = useCallback(
    (action: 'play' | 'pause' | 'seekBack' | 'seekForward') => {
      const p = playerRef.current;
      const curPos = p && typeof p.currentTime === 'number' && Number.isFinite(p.currentTime) ? p.currentTime : 0;
      if (action === 'play') {
        if (p && !p.playing) {
          markApplyingRemoteSync(450);
          p.play();
        }
        emitHostControl(SOCKET_EVENTS.VIDEO_PLAY, { positionSec: curPos });
        return;
      }
      if (action === 'pause') {
        if (p && p.playing) {
          markApplyingRemoteSync(450);
          p.pause();
        }
        emitHostControl(SOCKET_EVENTS.VIDEO_PAUSE, { positionSec: curPos });
        return;
      }
      const delta = action === 'seekBack' ? -10 : 10;
      const nextRaw = Math.max(0, curPos + delta);
      const nextPos =
        p && typeof p.duration === 'number' && Number.isFinite(p.duration) && p.duration > 0
          ? Math.min(p.duration, nextRaw)
          : nextRaw;
      if (p) {
        markApplyingRemoteSync(450);
        p.currentTime = nextPos;
      }
      emitHostControl(SOCKET_EVENTS.VIDEO_SEEK, { positionSec: nextPos });
    },
    [emitHostControl, markApplyingRemoteSync],
  );

  const handleToggleLandscape = async () => {
    if (isLandscape) {
      await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(
        () => undefined,
      );
      setIsLandscape(false);
    } else {
      await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(
        () => undefined,
      );
      setIsLandscape(true);
    }
  };

  const handleSendChat = async () => {
    if (!chatInput.trim() || !room?.conversationId) return;
    try {
      const res = await mobileApiClient.messages.send(room.conversationId, {
        type: 'TEXT',
        content: chatInput.trim(),
      });
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message],
      );
      setChatInput('');
    } catch (err) {
      setStatusMsg(err instanceof FlickFusionApiError ? err.message : 'Send failed');
    }
  };

  if (loading || !room) {
    return (
      <SafeAreaView
        edges={['top', 'bottom']}
        className="flex-1 items-center justify-center bg-[#0B0D17]"
        style={{ flex: 1, backgroundColor: '#0B0D17', alignItems: 'center', justifyContent: 'center' }}
      >
        <ActivityIndicator color="#8B5CF6" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      className="flex-1 bg-[#0B0D17]"
      style={{ flex: 1, backgroundColor: '#0B0D17' }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        className="flex-1"
        style={{ flex: 1 }}
      >
        <View className="flex-row items-center justify-between gap-2 px-4 py-2.5">
          <Pressable
            onPress={() =>
              void mobileApiClient.rooms
                .leave(room.id)
                .catch(() => undefined)
                .finally(() => router.back())
            }
            className="rounded-full bg-[#1C2033] px-3 py-1.5"
          >
            <Text className="text-xs font-semibold text-[#F8FAFC]">← Leave</Text>
          </Pressable>
          <Text className="flex-1 px-1 text-center text-xs font-bold text-[#F8FAFC]" numberOfLines={1}>
            {room.name} ({room.inviteCode})
          </Text>
          {isHost && (
            <Pressable
              onPress={() =>
                void mobileApiClient.rooms
                  .close(room.id)
                  .catch(() => undefined)
                  .finally(() => router.replace('/(tabs)/rooms'))
              }
              className="rounded-full bg-[#EF4444]/20 px-3 py-1.5"
            >
              <Text className="text-xs font-semibold text-[#FCA5A5]">End</Text>
            </Pressable>
          )}
          <Pressable
            onPress={() => {
              const sock = socketRef.current;
              if (!sock) return;
              void syncMobileClock(sock).then(() => {
                sock.emit(SOCKET_EVENTS.VIDEO_SYNC, { roomId: room.id });
              });
            }}
            className="rounded-full bg-[#8B5CF6] px-3 py-1.5"
          >
            <Text className="text-xs font-semibold text-white">Sync</Text>
          </Pressable>
        </View>

        {/* Top Video Player */}
        <View className="relative bg-black">
          {playableUrl ? (
            <RoomSyncedPlayer
              key={playableUrl}
              playableUrl={playableUrl}
              isHost={isHost}
              compact={compactPlayer}
              videoViewRef={videoViewRef}
              activeCueText={activeCueText}
              isApplyingRemoteSyncRef={applyingRemoteSyncRef}
              onPlayerReady={handlePlayerReady}
              onStatusChange={handlePlayerStatusChange}
              onSyncTrigger={handleSyncTrigger}
              onHostPlaybackEvent={handleHostPlaybackEvent}
              onStreamError={setStatusMsg}
            />
          ) : (
            <View
              style={
                compactPlayer
                  ? { width: '100%', height: 112 }
                  : { width: '100%', aspectRatio: 16 / 9 }
              }
              className="items-center justify-center bg-[#131625] p-5"
            >
              <Text className="text-center text-xs text-[#94A3B8]">
                {statusMsg || 'Waiting for host to select a video...'}
              </Text>
            </View>
          )}
          {statusMsg && playableUrl && (
            <View className="bg-[#EF4444]/20 px-4 py-2">
              <Text className="text-xs text-[#FCA5A5]">{statusMsg}</Text>
            </View>
          )}
          {lastBurst && (
            <View className="absolute bottom-3 right-3 rounded-full bg-black/80 px-3 py-1">
              <Text className="text-xs text-white">{lastBurst}</Text>
            </View>
          )}
        </View>

        {/* Host Controls + Quick Reactions */}
        <View className="gap-2 border-b border-white/10 bg-[#131625] px-4 py-2.5">
          <View className="flex-row flex-wrap items-center gap-2">
            {isHost ? (
              <>
                <Pressable
                  onPress={() => handleQuickHostAction('play')}
                  className="rounded-lg bg-[#8B5CF6] px-3 py-1.5"
                >
                  <Text className="text-xs font-semibold text-white">Play All</Text>
                </Pressable>
                <Pressable
                  onPress={() => handleQuickHostAction('pause')}
                  className="rounded-lg bg-[#1C2033] px-3 py-1.5"
                >
                  <Text className="text-xs text-white">Pause All</Text>
                </Pressable>
                <Pressable
                  onPress={() => handleQuickHostAction('seekBack')}
                  className="rounded-lg bg-[#1C2033] px-2.5 py-1.5"
                >
                  <Text className="text-xs text-white">-10s</Text>
                </Pressable>
                <Pressable
                  onPress={() => handleQuickHostAction('seekForward')}
                  className="rounded-lg bg-[#1C2033] px-2.5 py-1.5"
                >
                  <Text className="text-xs text-white">+10s</Text>
                </Pressable>
              </>
            ) : (
              <Text className="text-xs font-semibold text-[#A855F7]">Synced to Host</Text>
            )}
            {stream?.remoteRelayUrl && (
              <Pressable
                onPress={() => setUseRelayStream((v) => !v)}
                className={`rounded-lg px-2.5 py-1.5 ${
                  useRelayStream ? 'bg-[#8B5CF6]' : 'bg-[#1C2033]'
                }`}
              >
                <Text className="text-xs font-semibold text-white">
                  {useRelayStream ? 'Relay Stream' : 'LAN Auto'}
                </Text>
              </Pressable>
            )}
            <View className="ml-auto flex-row items-center gap-1.5">
              <Pressable
                onPress={() => setCompactPlayer((v) => !v)}
                className={`rounded-lg border px-2.5 py-1.5 ${
                  compactPlayer
                    ? 'border-[#8B5CF6] bg-[#8B5CF6]/20'
                    : 'border-white/10 bg-[#1C2033]'
                }`}
              >
                <Text className="text-xs font-medium text-[#E2E8F0]">
                  {compactPlayer ? 'Expand Video' : 'Compact'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void handleToggleLandscape()}
                className="rounded-lg border border-white/10 bg-[#1C2033] px-2.5 py-1.5"
              >
                <Text className="text-xs font-medium text-[#E2E8F0]">
                  {isLandscape ? 'Portrait' : 'Landscape'}
                </Text>
              </Pressable>
            </View>
          </View>

          <View className="flex-row flex-wrap items-center justify-between gap-2">
            <View className="flex-row flex-wrap items-center gap-1.5">
              {MOBILE_REACTIONS.map((emoji) => (
                <Pressable
                  key={emoji}
                  onPress={() =>
                    socketRef.current?.emit(SOCKET_EVENTS.ROOM_REACTION, { roomId: room.id, emoji })
                  }
                  className="rounded-lg border border-white/10 bg-[#1C2033] px-2.5 py-1"
                >
                  <Text className="text-sm">{emoji}</Text>
                </Pressable>
              ))}
            </View>

            <View className="flex-row items-center gap-1.5">
              {!voiceActive ? (
                <Pressable
                  onPress={() => void joinRoomVoice()}
                  className="rounded-lg bg-[#8B5CF6] px-3 py-1.5"
                >
                  <Text className="text-[11px] font-semibold text-white">
                    Join Voice ({voiceParticipants.length})
                  </Text>
                </Pressable>
              ) : (
                <>
                  <Pressable
                    onPress={toggleMute}
                    className={`rounded-lg px-2.5 py-1.5 ${
                      isMuted ? 'bg-[#EF4444]/30' : 'bg-[#22C55E]/25'
                    }`}
                  >
                    <Text className="text-[11px] font-semibold text-white">
                      {isMuted ? 'Unmute' : 'Mic On'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={leaveRoomVoice}
                    className="rounded-lg bg-[#EF4444]/25 px-2.5 py-1.5"
                  >
                    <Text className="text-[11px] font-semibold text-[#FCA5A5]">Leave</Text>
                  </Pressable>
                </>
              )}
            </View>
          </View>
          {(voiceError || voiceParticipants.length > 0) && (
            <Text className="text-[11px] text-[#CBD5E1]">
              {voiceError
                ? voiceError
                : `${voiceParticipants.length} in voice · ${nativeAudioSupported ? 'WebRTC Active' : 'Dev Build Audio Ready'}`}
            </Text>
          )}
        </View>

        {/* Tabs */}
        <View className="flex-row gap-2 px-4 pt-3">
          <Pressable
            onPress={() => setTab('chat')}
            className={`flex-1 items-center rounded-xl py-2 ${
              tab === 'chat' ? 'bg-[#8B5CF6]' : 'bg-[#1C2033]'
            }`}
          >
            <Text className="text-xs font-semibold text-white">Room Chat</Text>
          </Pressable>
          <Pressable
            onPress={() => setTab('participants')}
            className={`flex-1 items-center rounded-xl py-2 ${
              tab === 'participants' ? 'bg-[#8B5CF6]' : 'bg-[#1C2033]'
            }`}
          >
            <Text className="text-xs font-semibold text-white">
              Viewers ({room.participants.length})
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setTab('ai')}
            className={`flex-1 items-center rounded-xl py-2 ${
              tab === 'ai' ? 'bg-[#EC4899]' : 'bg-[#1C2033]'
            }`}
          >
            <Text className="text-xs font-semibold text-white">AI Tools</Text>
          </Pressable>
        </View>

        {tab === 'ai' ? (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="px-4 py-3 pb-6">
            {room.media ? (
              <MobileAiDrawer
                mediaId={room.media.id}
                mediaTitle={room.media.title}
                isOwner={room.media.ownerId === user?.id}
                subtitles={availableSubtitles}
                activeSubtitleId={activeSubId}
                onSelectSubtitle={setActiveSubId}
                currentPositionSec={currentSec || latestSyncRef.current?.positionSec || 0}
                defaultExpanded
                onSeekToSec={(sec) => {
                  if (isHost && playerRef.current) {
                    playerRef.current.currentTime = sec;
                    emitHostControl(SOCKET_EVENTS.VIDEO_SEEK, { positionSec: sec });
                  } else {
                    setStatusMsg(`Scene is at ${Math.floor(sec)}s (host controls room seek).`);
                  }
                }}
                onSubtitlesUpdated={() => loadStream()}
              />
            ) : (
              <Text className="text-xs text-[#CBD5E1]">
                Select a video for this watch party to use FlickFusion AI tools.
              </Text>
            )}
          </ScrollView>
        ) : tab === 'chat' ? (
          <View className="flex-1 px-4 pt-2">
            <ScrollView
              className="flex-1"
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-2 py-2"
            >
              {messages.map((m) => (
                <View key={m.id} className="rounded-xl border border-white/10 bg-[#131625] p-2.5">
                  <Text className="text-[11px] font-semibold text-[#D8B4FE]">
                    {m.sender.displayName}
                  </Text>
                  <Text className="mt-0.5 text-xs text-[#F8FAFC]">{m.content}</Text>
                </View>
              ))}
            </ScrollView>
            <View className="flex-row gap-2 pb-3 pt-2">
              <TextInput
                value={chatInput}
                onChangeText={setChatInput}
                onSubmitEditing={() => void handleSendChat()}
                returnKeyType="send"
                placeholder="Chat with watch party..."
                placeholderTextColor="#94A3B8"
                className="flex-1 rounded-xl border border-white/15 bg-[#131625] px-3 py-2.5 text-xs text-[#F8FAFC]"
              />
              <Pressable
                onPress={() => void handleSendChat()}
                className="items-center justify-center rounded-xl bg-[#EC4899] px-4"
              >
                <Text className="text-xs font-semibold text-white">Send</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <ScrollView contentContainerClassName="gap-2.5 px-4 py-3">
            {isHost && myLibrary.length > 0 && (
              <View className="gap-1.5">
                <Text className="text-xs font-semibold text-[#94A3B8]">Switch Room Video:</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View className="flex-row gap-2">
                    {myLibrary.map((m) => (
                      <Pressable
                        key={m.id}
                        onPress={() =>
                          void mobileApiClient.rooms
                            .updateMedia(room.id, { mediaId: m.id })
                            .then(() => loadStream())
                        }
                        className={`rounded-xl px-3 py-2 ${
                          room.mediaId === m.id ? 'bg-[#EC4899]' : 'bg-[#1C2033]'
                        }`}
                      >
                        <Text className="text-xs text-white">{m.title}</Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              </View>
            )}

            {room.participants.map((p) => (
              <View
                key={p.id}
                className="flex-row items-center justify-between rounded-xl bg-[#131625] p-3"
              >
                <View>
                  <Text className="text-xs font-bold text-[#F8FAFC]">
                    {p.displayName} {p.role === 'HOST' ? '(Host)' : ''}
                  </Text>
                  <Text className="text-[11px] text-[#94A3B8]">{p.presenceStatus}</Text>
                </View>
                {isHost && p.userId !== user?.id && (
                  <View className="flex-row gap-1.5">
                    <Pressable
                      onPress={() =>
                        void mobileApiClient.rooms.muteParticipant(room.id, p.userId, {
                          isMuted: !p.isMuted,
                        })
                      }
                      className="rounded-lg bg-[#1C2033] px-2.5 py-1"
                    >
                      <Text className="text-[11px] text-[#94A3B8]">
                        {p.isMuted ? 'Unmute' : 'Mute'}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() =>
                        void mobileApiClient.rooms.removeParticipant(room.id, p.userId)
                      }
                      className="rounded-lg bg-[#EF4444]/20 px-2.5 py-1"
                    >
                      <Text className="text-[11px] text-[#FCA5A5]">Kick</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            ))}

            {isHost && (
              <Pressable
                onPress={() =>
                  void mobileApiClient.rooms
                    .close(room.id)
                    .then(() => router.replace('/(tabs)/rooms'))
                }
                className="mt-2 items-center rounded-xl bg-[#EF4444]/20 py-3"
              >
                <Text className="text-xs font-semibold text-[#FCA5A5]">Close Watch Party</Text>
              </Pressable>
            )}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
