import { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Captions,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Settings2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { SubtitleDto } from '@flickfusion/shared-types';
import {
  computeDriftCorrection,
  formatDuration,
  projectPlaybackPosition,
} from '@flickfusion/config';
import { resolveMediaAssetUrl } from '../../lib/api';

export interface PlayerSyncTarget {
  isPlaying: boolean;
  positionSec: number;
  playbackRate: number;
  serverTimeMs: number;
  sequence: number;
  clockOffsetMs: number;
}

interface VideoPlayerProps {
  src: string;
  streamType: 'range' | 'hls';
  poster?: string | null;
  subtitles?: SubtitleDto[];
  initialPositionSec?: number;
  title?: string;
  onProgressSave?: (positionSec: number, durationSec: number) => void;
  onTimeUpdate?: (positionSec: number) => void;
  seekRequest?: { seq: number; sec: number } | null;
  readOnlyTransport?: boolean;
  syncTarget?: PlayerSyncTarget | null;
  onHostPlay?: (positionSec: number) => void;
  onHostPause?: (positionSec: number) => void;
  onHostSeek?: (positionSec: number) => void;
  onHostRateChange?: (rate: number) => void;
}

export function VideoPlayer({
  src,
  streamType,
  poster,
  subtitles = [],
  initialPositionSec = 0,
  title,
  onProgressSave,
  onTimeUpdate,
  seekRequest = null,
  readOnlyTransport = false,
  syncTarget = null,
  onHostPlay,
  onHostPause,
  onHostSeek,
  onHostRateChange,
}: VideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const lastSavedSecRef = useRef<number>(initialPositionSec);
  const applyingRemoteSyncRef = useRef(false);
  const lastAppliedSeqRef = useRef<number>(-1);
  const lastPeriodicSeekAtRef = useRef<number>(0);
  const lastLocalHostControlAtRef = useRef<number>(0);
  const seekThrottleTimerRef = useRef<number | null>(null);
  const pendingHostSeekSecRef = useRef<number | null>(null);
  const onProgressSaveRef = useRef(onProgressSave);
  const onTimeUpdateRef = useRef(onTimeUpdate);
  const onHostPlayRef = useRef(onHostPlay);
  const onHostPauseRef = useRef(onHostPause);
  const onHostSeekRef = useRef(onHostSeek);
  const syncTargetRef = useRef<PlayerSyncTarget | null>(syncTarget);
  const applyRemoteSyncStateRef = useRef<(target: PlayerSyncTarget, forceSeek?: boolean) => void>(
    () => undefined,
  );

  useEffect(() => {
    onProgressSaveRef.current = onProgressSave;
    onTimeUpdateRef.current = onTimeUpdate;
    onHostPlayRef.current = onHostPlay;
    onHostPauseRef.current = onHostPause;
    onHostSeekRef.current = onHostSeek;
    syncTargetRef.current = syncTarget;
  }, [onProgressSave, onTimeUpdate, onHostPlay, onHostPause, onHostSeek, syncTarget]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeSubtitleId, setActiveSubtitleId] = useState<string>(
    subtitles.find((s) => s.isDefault)?.id ?? subtitles[0]?.id ?? 'off',
  );
  const [qualityLevels, setQualityLevels] = useState<{ index: number; label: string }[]>([]);
  const [selectedQuality, setSelectedQuality] = useState<number>(-1);
  const [audioTracks, setAudioTracks] = useState<{ index: number; label: string }[]>([]);
  const [selectedAudio, setSelectedAudio] = useState<number>(0);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [seekFeedback, setSeekFeedback] = useState<string | null>(null);
  const [pipNotice, setPipNotice] = useState<string | null>(null);
  const [autoMutedNotice, setAutoMutedNotice] = useState(false);

  const saveProgressNow = useCallback(() => {
    const video = videoRef.current;
    const progressCb = onProgressSaveRef.current;
    if (!video || !progressCb) return;
    const pos = Math.floor(video.currentTime);
    const dur = Math.floor(video.duration || 0);
    if (pos !== lastSavedSecRef.current && dur > 0) {
      lastSavedSecRef.current = pos;
      progressCb(pos, dur);
    }
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    hlsRef.current?.destroy();
    hlsRef.current = null;
    lastAppliedSeqRef.current = -1;
    lastAppliedSeqRef.current = 0;

    if (streamType === 'hls' && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(src);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const levels = hls.levels.map((lvl, idx) => ({
          index: idx,
          label: lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`,
        }));
        setQualityLevels(levels);

        const audios = hls.audioTracks.map((trk, idx) => ({
          index: idx,
          label: trk.name || trk.lang || `Audio ${idx + 1}`,
        }));
        setAudioTracks(audios);
      });
    } else {
      video.src = src;
    }

    return () => {
      saveProgressNow();
      hlsRef.current?.destroy();
      hlsRef.current = null;
    };
  }, [src, streamType, saveProgressNow]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handleLoadedMetadata = () => {
      setDuration(video.duration || 0);
      if (syncTargetRef.current) {
        applyRemoteSyncStateRef.current(syncTargetRef.current, true);
      } else if (initialPositionSec > 2 && initialPositionSec < (video.duration || Infinity)) {
        video.currentTime = initialPositionSec;
        setCurrentTime(initialPositionSec);
      }
    };

    const handleCanPlay = () => {
      setIsBuffering(false);
      if (syncTargetRef.current) {
        applyRemoteSyncStateRef.current(syncTargetRef.current, false);
      }
    };

    const handleTimeUpdate = () => {
      setCurrentTime(video.currentTime);
      onTimeUpdateRef.current?.(video.currentTime);
      if (Math.abs(video.currentTime - lastSavedSecRef.current) >= 5) {
        saveProgressNow();
      }
    };

    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => {
      setIsPlaying(false);
      saveProgressNow();
    };
    const handleWaiting = () => setIsBuffering(true);
    const handlePlaying = () => setIsBuffering(false);
    const handleEnded = () => {
      setIsPlaying(false);
      saveProgressNow();
      if (!readOnlyTransport && !applyingRemoteSyncRef.current) {
        lastLocalHostControlAtRef.current = Date.now();
        onHostPauseRef.current?.(video.duration || video.currentTime || 0);
      }
    };

    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('canplay', handleCanPlay);
    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('play', handlePlay);
    video.addEventListener('pause', handlePause);
    video.addEventListener('waiting', handleWaiting);
    video.addEventListener('playing', handlePlaying);
    video.addEventListener('ended', handleEnded);

    return () => {
      if (seekThrottleTimerRef.current !== null) {
        window.clearTimeout(seekThrottleTimerRef.current);
      }
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('canplay', handleCanPlay);
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('play', handlePlay);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('waiting', handleWaiting);
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('ended', handleEnded);
    };
  }, [initialPositionSec, saveProgressNow, readOnlyTransport]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !seekRequest) return;
    const clamped = Math.max(0, Math.min(video.duration || seekRequest.sec, seekRequest.sec));
    video.currentTime = clamped;
    setCurrentTime(clamped);
  }, [seekRequest]);

  // Sync HTML5 textTrack visibility cleanly
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const tracks = video.textTracks;
    for (let i = 0; i < tracks.length; i++) {
      const sub = subtitles[i];
      tracks[i].mode = sub && sub.id === activeSubtitleId ? 'showing' : 'disabled';
    }
  }, [activeSubtitleId, subtitles]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const applyRemoteSyncState = useCallback(
    (target: PlayerSyncTarget, forceSeek = false) => {
      const video = videoRef.current;
      if (!video) return;

      const nowMs = Date.now();
      // Never let the host's own recent Play/Pause/Seek echo jump or stall the host player
      if (!readOnlyTransport && nowMs - lastLocalHostControlAtRef.current < 2500) {
        return;
      }

      if (video.readyState < 1) {
        return;
      }

      const nowServerMs = nowMs + target.clockOffsetMs;
      const rawDesiredPos = projectPlaybackPosition(target, nowServerMs);
      const hasDuration = Number.isFinite(video.duration) && video.duration > 0;
      const desiredPos = hasDuration ? Math.min(video.duration, rawDesiredPos) : rawDesiredPos;
      const atEndOfMedia = hasDuration && desiredPos >= video.duration - 0.25;
      const tolerance = forceSeek ? 0.45 : 1.5;
      const drift = computeDriftCorrection(video.currentTime || 0, desiredPos, tolerance);

      applyingRemoteSyncRef.current = true;
      if (video.playbackRate !== target.playbackRate) {
        video.playbackRate = target.playbackRate;
        setPlaybackRate(target.playbackRate);
      }

      // Background periodic seeks wait until enough buffered frames exist, while play/pause runs as soon as metadata is loaded.
      if (
        drift.action === 'seek' &&
        (forceSeek || (video.readyState >= 3 && nowMs - lastPeriodicSeekAtRef.current >= 4500))
      ) {
        video.currentTime = desiredPos;
        setCurrentTime(desiredPos);
        lastPeriodicSeekAtRef.current = nowMs;
      }

      if (target.isPlaying && !atEndOfMedia && video.paused) {
        void video
          .play()
          .then(() => {
            if (!video.muted) {
              setAutoMutedNotice(false);
            }
          })
          .catch(() => {
            // Browsers may block unmuted autoplay until user gesture; mute fallback keeps playback synced
            video.muted = true;
            setIsMuted(true);
            setAutoMutedNotice(true);
            void video.play().catch(() => undefined);
          });
      } else if ((!target.isPlaying || atEndOfMedia) && !video.paused) {
        video.pause();
      }

      window.setTimeout(() => {
        applyingRemoteSyncRef.current = false;
      }, 120);
    },
    [readOnlyTransport],
  );

  useEffect(() => {
    applyRemoteSyncStateRef.current = applyRemoteSyncState;
  }, [applyRemoteSyncState]);

  useEffect(() => {
    if (!syncTarget) return;
    const seqChanged = syncTarget.sequence !== lastAppliedSeqRef.current;
    if (seqChanged) {
      lastAppliedSeqRef.current = syncTarget.sequence;
      applyRemoteSyncState(syncTarget, true);
    }
  }, [syncTarget, applyRemoteSyncState]);

  // Continuous lightweight drift check for viewers (host stays authoritative without self-seeking)
  useEffect(() => {
    if (!syncTarget || !readOnlyTransport) return;
    const timer = window.setInterval(() => {
      applyRemoteSyncState(syncTarget, false);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [syncTarget, readOnlyTransport, applyRemoteSyncState]);

  const togglePlay = useCallback(() => {
    if (readOnlyTransport) return;
    const video = videoRef.current;
    if (!video) return;
    lastLocalHostControlAtRef.current = Date.now();
    if (video.paused) {
      void video.play().catch(() => undefined);
      onHostPlayRef.current?.(video.currentTime || 0);
    } else {
      video.pause();
      onHostPauseRef.current?.(video.currentTime || 0);
    }
  }, [readOnlyTransport]);

  const seekBy = useCallback(
    (deltaSec: number) => {
      if (readOnlyTransport) return;
      const video = videoRef.current;
      if (!video) return;
      lastLocalHostControlAtRef.current = Date.now();
      const next = Math.max(0, Math.min(video.duration || 0, video.currentTime + deltaSec));
      video.currentTime = next;
      setCurrentTime(next);
      setSeekFeedback(deltaSec > 0 ? `+${deltaSec}s` : `${deltaSec}s`);
      window.setTimeout(() => setSeekFeedback(null), 650);
      onHostSeekRef.current?.(next);
    },
    [readOnlyTransport],
  );

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setIsMuted(video.muted);
    if (!video.muted) {
      setAutoMutedNotice(false);
    }
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      await el.requestFullscreen?.().catch(() => undefined);
    } else {
      await document.exitFullscreen?.().catch(() => undefined);
    }
  }, []);

  const togglePiP = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    if (!document.pictureInPictureEnabled) {
      setPipNotice('Picture-in-Picture is not supported in this browser.');
      window.setTimeout(() => setPipNotice(null), 2500);
      return;
    }
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      setPipNotice('Picture-in-Picture could not be activated right now.');
      window.setTimeout(() => setPipNotice(null), 2500);
    }
  }, []);

  // Desktop keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      switch (e.key.toLowerCase()) {
        case ' ':
        case 'k':
          e.preventDefault();
          togglePlay();
          break;
        case 'arrowleft':
        case 'j':
          e.preventDefault();
          seekBy(-10);
          break;
        case 'arrowright':
        case 'l':
          e.preventDefault();
          seekBy(10);
          break;
        case 'arrowup':
          e.preventDefault();
          if (videoRef.current) {
            const v = Math.min(1, videoRef.current.volume + 0.1);
            videoRef.current.volume = v;
            setVolume(v);
          }
          break;
        case 'arrowdown':
          e.preventDefault();
          if (videoRef.current) {
            const v = Math.max(0, videoRef.current.volume - 0.1);
            videoRef.current.volume = v;
            setVolume(v);
          }
          break;
        case 'm':
          toggleMute();
          break;
        case 'f':
          void toggleFullscreen();
          break;
        case 'p':
          void togglePiP();
          break;
        case 'c':
          if (subtitles.length > 0) {
            setActiveSubtitleId((prev) => (prev === 'off' ? subtitles[0].id : 'off'));
          }
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [seekBy, subtitles, toggleFullscreen, toggleMute, togglePiP, togglePlay]);

  const handleDoubleClick = (e: React.MouseEvent<HTMLVideoElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    seekBy(clickX < rect.width / 2 ? -10 : 10);
  };

  return (
    <div
      ref={containerRef}
      className="group relative overflow-hidden rounded-2xl border border-white/10 bg-black shadow-card"
    >
      <video
        ref={videoRef}
        poster={poster ?? undefined}
        playsInline
        crossOrigin="anonymous"
        onClick={togglePlay}
        onDoubleClick={handleDoubleClick}
        className="aspect-video w-full cursor-pointer bg-black object-contain"
      >
        {subtitles.map((sub) => (
          <track
            key={sub.id}
            kind="subtitles"
            src={resolveMediaAssetUrl(sub.fileUrl) ?? undefined}
            srcLang={sub.language}
            label={sub.label}
            default={sub.id === activeSubtitleId}
          />
        ))}
      </video>

      {/* Buffering & Seek Overlays */}
      {isBuffering && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35">
          <Loader2 className="h-10 w-10 animate-spin text-[#8B5CF6]" />
        </div>
      )}

      {seekFeedback && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="rounded-full bg-black/75 px-4 py-2 text-sm font-bold text-white ring-1 ring-[#8B5CF6]">
            {seekFeedback}
          </span>
        </div>
      )}

      {pipNotice && (
        <div className="pointer-events-none absolute right-4 top-4 rounded-xl bg-black/80 px-3 py-1.5 text-xs text-[#F8FAFC]">
          {pipNotice}
        </div>
      )}

      {autoMutedNotice && isMuted && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleMute();
          }}
          className="absolute left-4 top-4 z-20 flex items-center gap-2 rounded-full bg-black/85 px-3.5 py-1.5 text-xs font-semibold text-white ring-1 ring-[#8B5CF6] transition hover:bg-[#8B5CF6]/80"
        >
          <VolumeX className="h-3.5 w-3.5 text-[#F43F5E]" />
          Audio muted by browser — Click to unmute
        </button>
      )}

      {/* Control Bar */}
      <div className="bg-gradient-to-t from-black/95 via-black/70 to-transparent px-4 pb-3 pt-8">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          {title ? (
            <p className="truncate text-xs font-medium text-[#94A3B8]">{title}</p>
          ) : (
            <span />
          )}
          {readOnlyTransport && (
            <span className="shrink-0 rounded-full bg-[#8B5CF6]/20 px-2.5 py-0.5 text-[10px] font-semibold text-[#A855F7] ring-1 ring-[#8B5CF6]/40">
              Synced to Host
            </span>
          )}
        </div>

        {/* Seek Bar */}
        <input
          type="range"
          aria-label="Seek video"
          min={0}
          max={duration || 100}
          step={0.5}
          value={currentTime}
          disabled={readOnlyTransport}
          onChange={(e) => {
            if (readOnlyTransport) return;
            const val = Number(e.target.value);
            if (videoRef.current) videoRef.current.currentTime = val;
            setCurrentTime(val);
            lastLocalHostControlAtRef.current = Date.now();
            pendingHostSeekSecRef.current = val;
            if (seekThrottleTimerRef.current === null) {
              seekThrottleTimerRef.current = window.setTimeout(() => {
                seekThrottleTimerRef.current = null;
                if (pendingHostSeekSecRef.current !== null) {
                  const committed = pendingHostSeekSecRef.current;
                  pendingHostSeekSecRef.current = null;
                  onHostSeekRef.current?.(committed);
                }
              }, 180);
            }
          }}
          onPointerUp={() => {
            if (readOnlyTransport) return;
            lastLocalHostControlAtRef.current = Date.now();
            if (seekThrottleTimerRef.current !== null) {
              window.clearTimeout(seekThrottleTimerRef.current);
              seekThrottleTimerRef.current = null;
            }
            if (pendingHostSeekSecRef.current !== null) {
              const committed = pendingHostSeekSecRef.current;
              pendingHostSeekSecRef.current = null;
              onHostSeekRef.current?.(committed);
            }
          }}
          className={`mb-2.5 h-1.5 w-full accent-[#8B5CF6] ${
            readOnlyTransport ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
          }`}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              disabled={readOnlyTransport}
              className="rounded-lg bg-white/10 p-2 text-white hover:bg-[#8B5CF6] disabled:cursor-not-allowed disabled:opacity-50"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => seekBy(-10)}
              disabled={readOnlyTransport}
              className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Seek back 10 seconds"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => seekBy(10)}
              disabled={readOnlyTransport}
              className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Seek forward 10 seconds"
            >
              <RotateCw className="h-4 w-4" />
            </button>

            <div className="hidden items-center gap-1.5 sm:flex">
              <button
                type="button"
                onClick={toggleMute}
                className="rounded-lg p-1.5 text-[#94A3B8] hover:text-white"
                aria-label={isMuted ? 'Unmute' : 'Mute'}
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <input
                type="range"
                aria-label="Volume"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (videoRef.current) {
                    videoRef.current.volume = v;
                    videoRef.current.muted = v === 0;
                  }
                  setVolume(v);
                  setIsMuted(v === 0);
                  if (v > 0) {
                    setAutoMutedNotice(false);
                  }
                }}
                className="w-20 accent-[#EC4899]"
              />
            </div>

            <span className="ml-1 font-mono text-xs text-[#F8FAFC]">
              {formatDuration(currentTime)} / {formatDuration(duration)}
            </span>
          </div>

          <div className="relative flex items-center gap-1.5">
            {subtitles.length > 0 && (
              <select
                aria-label="Subtitle track"
                value={activeSubtitleId}
                onChange={(e) => setActiveSubtitleId(e.target.value)}
                className="rounded-lg bg-[#1C2033] px-2 py-1.5 text-xs text-[#F8FAFC] outline-none ring-1 ring-white/10"
              >
                <option value="off">Subtitles: Off</option>
                {subtitles.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.label} ({sub.language})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setShowSettingsMenu((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#1C2033] px-2.5 py-1.5 text-xs font-medium text-[#F8FAFC] ring-1 ring-white/10 hover:ring-[#8B5CF6]"
              aria-label="Playback speed and quality settings"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>{playbackRate}x</span>
            </button>

            {showSettingsMenu && (
              <div className="ff-glass absolute bottom-11 right-0 z-20 w-56 space-y-3 rounded-xl p-3 text-xs shadow-card">
                <div>
                  <p className="mb-1 font-semibold text-[#94A3B8]">Playback Speed</p>
                  <div className="grid grid-cols-3 gap-1">
                    {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        disabled={readOnlyTransport}
                        onClick={() => {
                          if (readOnlyTransport) return;
                          if (videoRef.current) videoRef.current.playbackRate = rate;
                          setPlaybackRate(rate);
                          onHostRateChange?.(rate);
                        }}
                        className={`rounded-md py-1 font-medium ${
                          playbackRate === rate
                            ? 'bg-[#8B5CF6] text-white'
                            : 'bg-[#1C2033] text-[#94A3B8]'
                        }`}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>
                </div>

                {qualityLevels.length > 0 && (
                  <div>
                    <p className="mb-1 font-semibold text-[#94A3B8]">Video Quality</p>
                    <select
                      value={selectedQuality}
                      onChange={(e) => {
                        const lvl = Number(e.target.value);
                        if (hlsRef.current) hlsRef.current.currentLevel = lvl;
                        setSelectedQuality(lvl);
                      }}
                      className="w-full rounded-lg bg-[#1C2033] px-2 py-1.5 text-[#F8FAFC]"
                    >
                      <option value={-1}>Auto</option>
                      {qualityLevels.map((q) => (
                        <option key={q.index} value={q.index}>
                          {q.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {audioTracks.length > 1 && (
                  <div>
                    <p className="mb-1 font-semibold text-[#94A3B8]">Audio Track</p>
                    <select
                      value={selectedAudio}
                      onChange={(e) => {
                        const idx = Number(e.target.value);
                        if (hlsRef.current) hlsRef.current.audioTrack = idx;
                        setSelectedAudio(idx);
                      }}
                      className="w-full rounded-lg bg-[#1C2033] px-2 py-1.5 text-[#F8FAFC]"
                    >
                      {audioTracks.map((a) => (
                        <option key={a.index} value={a.index}>
                          {a.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => void togglePiP()}
              className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-white/10 hover:text-white"
              aria-label="Picture in Picture"
              title="Picture-in-Picture (P)"
            >
              <PictureInPicture2 className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (subtitles.length > 0) {
                  setActiveSubtitleId((prev) => (prev === 'off' ? subtitles[0].id : 'off'));
                }
              }}
              className={`rounded-lg p-1.5 hover:bg-white/10 ${
                activeSubtitleId !== 'off' ? 'text-[#A855F7]' : 'text-[#94A3B8]'
              }`}
              aria-label="Toggle subtitles"
              title="Toggle Subtitles (C)"
            >
              <Captions className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-white/10 hover:text-white"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              title="Fullscreen (F)"
            >
              {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
