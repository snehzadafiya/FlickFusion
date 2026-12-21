import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useVideoPlayer, VideoView } from 'expo-video';
import { SafeAreaView } from 'react-native-safe-area-context';
import { parseSubtitleCues, type SubtitleCue } from '@flickfusion/config';
import type { MediaItemDto, StreamAccessDto } from '@flickfusion/shared-types';
import { MobileAiDrawer } from '../../src/components/MobileAiDrawer';
import { MobileStreamModeSwitch } from '../../src/components/MobileStreamModeSwitch';
import { mobileApiClient, resolveMobileAssetUrl } from '../../src/lib/api';

export default function MobileWatchScreen() {
  const { id, localUri, localTitle } = useLocalSearchParams<{
    id: string;
    localUri?: string;
    localTitle?: string;
  }>();
  const router = useRouter();
  const videoViewRef = useRef<VideoView | null>(null);

  const [media, setMedia] = useState<MediaItemDto | null>(null);
  const [stream, setStream] = useState<StreamAccessDto | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [isLandscape, setIsLandscape] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [activeSubId, setActiveSubId] = useState<string>('off');
  const [subCues, setSubCues] = useState<SubtitleCue[]>([]);
  const [currentSec, setCurrentSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);

  const isLocalFile = id === 'local' && Boolean(localUri);

  useEffect(() => {
    if (isLocalFile || !id) return;
    Promise.all([mobileApiClient.media.get(id), mobileApiClient.stream.getAccess(id)])
      .then(([mRes, sRes]) => {
        setMedia(mRes.media);
        setStream(sRes);
        const defSub = sRes.subtitles.find((s) => s.isDefault) ?? sRes.subtitles[0];
        if (defSub) setActiveSubId(defSub.id);
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load media stream');
      });
  }, [id, isLocalFile]);

  const playableUrl = useMemo(() => {
    if (isLocalFile && localUri) return localUri;
    if (!stream) return null;
    return resolveMobileAssetUrl(stream.streamUrl) ?? stream.streamUrl;
  }, [isLocalFile, localUri, stream]);

  const player = useVideoPlayer(playableUrl ?? '', (p) => {
    p.loop = false;
    if (playableUrl) {
      const resumePos = media?.watchProgress?.positionSec ?? 0;
      if (resumePos > 2) {
        p.currentTime = resumePos;
      }
      p.play();
    }
  });

  // Load selected subtitle cues for synchronized overlay rendering
  useEffect(() => {
    if (activeSubId === 'off' || !stream) {
      setSubCues([]);
      return;
    }
    const sub = stream.subtitles.find((s) => s.id === activeSubId);
    const subUrl = resolveMobileAssetUrl(sub?.fileUrl);
    if (!subUrl) return;
    fetch(subUrl)
      .then((r) => r.text())
      .then((txt) => setSubCues(parseSubtitleCues(txt)))
      .catch(() => setSubCues([]));
  }, [activeSubId, stream]);

  // Progress polling & resume persistence
  useEffect(() => {
    if (!playableUrl) return;
    let lastSaved = -1;
    const timer = setInterval(() => {
      const pos = Math.floor(player.currentTime || 0);
      setCurrentSec(pos);
      if (!isLocalFile && id && Math.abs(pos - lastSaved) >= 5 && (player.duration || 0) > 0) {
        lastSaved = pos;
        void mobileApiClient.media
          .updateProgress(id, {
            positionSec: pos,
            durationSec: Math.floor(player.duration || 0),
          })
          .catch(() => undefined);
      }
    }, 1000);

    return () => {
      clearInterval(timer);
      if (!isLocalFile && id && (player.duration || 0) > 0) {
        void mobileApiClient.media
          .updateProgress(id, {
            positionSec: Math.floor(player.currentTime || 0),
            durationSec: Math.floor(player.duration || 0),
          })
          .catch(() => undefined);
      }
    };
  }, [id, isLocalFile, playableUrl, player]);

  useEffect(() => {
    return () => {
      void ScreenOrientation.unlockAsync().catch(() => undefined);
    };
  }, []);

  const activeCueText = useMemo(() => {
    const found = subCues.find((c) => currentSec >= c.startSec && currentSec <= c.endSec);
    return found?.text ?? null;
  }, [subCues, currentSec]);

  const toggleLandscape = async () => {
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
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-4 px-4 py-4 pb-8"
        >
        <View className="flex-row items-center justify-between">
          <Pressable onPress={() => router.back()} className="rounded-xl bg-[#1C2033] px-3 py-1.5">
            <Text className="text-xs font-semibold text-[#F8FAFC]">← Back</Text>
          </Pressable>
          <Pressable
            onPress={() => setIsLocked((v) => !v)}
            className={`rounded-xl px-3 py-1.5 ${isLocked ? 'bg-[#EC4899]' : 'bg-[#1C2033]'}`}
          >
            <Text className="text-xs font-semibold text-white">
              {isLocked ? 'Unlock Screen' : 'Lock Controls'}
            </Text>
          </Pressable>
        </View>

        {errorMsg ? (
          <View className="rounded-2xl bg-[#EF4444]/15 p-5">
            <Text className="text-sm font-semibold text-[#FCA5A5]">{errorMsg}</Text>
          </View>
        ) : !playableUrl ? (
          <View className="h-56 items-center justify-center rounded-2xl bg-[#131625]">
            <ActivityIndicator color="#8B5CF6" />
          </View>
        ) : (
          <View className="relative overflow-hidden rounded-2xl bg-black">
            <VideoView
              ref={videoViewRef}
              player={player}
              style={{ width: '100%', aspectRatio: 16 / 9 }}
              nativeControls={!isLocked}
              fullscreenOptions={{ enable: true }}
              allowsPictureInPicture
            />
            {activeCueText && (
              <View className="pointer-events-none absolute bottom-10 left-4 right-4 items-center">
                <View className="rounded-lg bg-black/80 px-3 py-1">
                  <Text className="text-center text-xs font-medium text-white">
                    {activeCueText}
                  </Text>
                </View>
              </View>
            )}
          </View>
        )}

        {!isLocked && playableUrl && (
          <View className="gap-3 rounded-2xl border border-white/10 bg-[#131625] p-4">
            <Text className="text-base font-bold text-[#F8FAFC]">
              {isLocalFile ? localTitle || 'Local Video' : media?.title || 'Playing'}
            </Text>

            <View className="flex-row flex-wrap gap-2">
              <Pressable
                onPress={() => {
                  if (isPlaying) player.pause();
                  else player.play();
                  setIsPlaying(!isPlaying);
                }}
                className="rounded-xl bg-[#8B5CF6] px-3.5 py-2"
              >
                <Text className="text-xs font-semibold text-white">
                  {isPlaying ? 'Pause' : 'Play'}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  player.currentTime = Math.max(0, (player.currentTime || 0) - 10);
                }}
                className="rounded-xl bg-[#1C2033] px-3 py-2"
              >
                <Text className="text-xs font-semibold text-[#F8FAFC]">-10s</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  player.currentTime = (player.currentTime || 0) + 10;
                }}
                className="rounded-xl bg-[#1C2033] px-3 py-2"
              >
                <Text className="text-xs font-semibold text-[#F8FAFC]">+10s</Text>
              </Pressable>

              <Pressable
                onPress={() => void toggleLandscape()}
                className="rounded-xl bg-[#1C2033] px-3 py-2"
              >
                <Text className="text-xs font-semibold text-[#F8FAFC]">
                  {isLandscape ? 'Portrait' : 'Landscape'}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void videoViewRef.current?.enterFullscreen()}
                className="rounded-xl bg-[#1C2033] px-3 py-2"
              >
                <Text className="text-xs font-semibold text-[#F8FAFC]">Fullscreen</Text>
              </Pressable>
            </View>

            <View className="flex-row flex-wrap items-center gap-2 pt-1">
              <Text className="text-xs font-medium text-[#CBD5E1]">Speed:</Text>
              {[0.75, 1, 1.25, 1.5, 2].map((r) => (
                <Pressable
                  key={r}
                  onPress={() => {
                    player.playbackRate = r;
                    setSpeed(r);
                  }}
                  className={`rounded-lg border px-2.5 py-1 ${
                    speed === r
                      ? 'border-[#8B5CF6] bg-[#8B5CF6]'
                      : 'border-white/10 bg-[#1C2033]'
                  }`}
                >
                  <Text className="text-xs font-semibold text-white">{r}x</Text>
                </Pressable>
              ))}
            </View>

            {stream && stream.subtitles.length > 0 && (
              <View className="flex-row flex-wrap items-center gap-2 pt-1">
                <Text className="text-xs font-medium text-[#CBD5E1]">Subtitles:</Text>
                <Pressable
                  onPress={() => setActiveSubId('off')}
                  className={`rounded-lg px-2.5 py-1 ${
                    activeSubId === 'off' ? 'bg-[#EC4899]' : 'bg-[#1C2033]'
                  }`}
                >
                  <Text className="text-xs text-white">Off</Text>
                </Pressable>
                {stream.subtitles.map((s) => (
                  <Pressable
                    key={s.id}
                    onPress={() => setActiveSubId(s.id)}
                    className={`rounded-lg px-2.5 py-1 ${
                      activeSubId === s.id ? 'bg-[#EC4899]' : 'bg-[#1C2033]'
                    }`}
                  >
                    <Text className="text-xs text-white">{s.label}</Text>
                  </Pressable>
                ))}
              </View>
            )}

            {stream && <MobileStreamModeSwitch stream={stream} player={player} />}
          </View>
        )}

        {id && !isLocalFile && stream && (
          <MobileAiDrawer
            mediaId={id}
            mediaTitle="Current Video"
            isOwner
            subtitles={stream.subtitles}
            currentPositionSec={currentSec}
            onSeekToSec={(sec) => {
              player.currentTime = sec;
            }}
            onSubtitlesUpdated={() => {
              if (!id) return;
              void mobileApiClient.stream.getAccess(id).then((res) => setStream(res));
            }}
          />
        )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
