import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { VideoPlayer } from 'expo-video';
import type { StreamAccessDto } from '@flickfusion/shared-types';
import { resolveMobileAssetUrl } from '../lib/api';

export function MobileStreamModeSwitch({
  stream,
  player,
}: {
  stream: StreamAccessDto;
  player: VideoPlayer;
}) {
  const [useRelay, setUseRelay] = useState(false);

  if (!stream.remoteRelayUrl) {
    return null;
  }

  const toggleMode = () => {
    const nextRelay = !useRelay;
    const rawUrl = nextRelay && stream.remoteRelayUrl ? stream.remoteRelayUrl : stream.streamUrl;
    const resolved = resolveMobileAssetUrl(rawUrl) ?? rawUrl;
    const resumeSec = player.currentTime || 0;
    const wasPlaying = player.playing;

    setUseRelay(nextRelay);
    try {
      player.replace(resolved);
      if (resumeSec > 1) {
        player.currentTime = resumeSec;
      }
      if (wasPlaying) {
        player.play();
      }
    } catch {
      // Ignore transient swap errors if player unmounted
    }
  };

  return (
    <View className="flex-row flex-wrap items-center justify-between gap-2 pt-1">
      <View className="flex-1">
        <Text className="text-xs text-[#94A3B8]">
          Route: {useRelay ? 'Remote Secure Relay' : stream.hostOnline ? 'Direct LAN / Auto' : 'Fallback'}
        </Text>
      </View>
      <Pressable
        onPress={toggleMode}
        className={`rounded-lg px-3 py-1.5 ${useRelay ? 'bg-[#8B5CF6]' : 'bg-[#1C2033]'}`}
      >
        <Text className="text-xs font-semibold text-white">
          {useRelay ? 'Use Direct LAN' : 'Switch to Remote Relay'}
        </Text>
      </Pressable>
    </View>
  );
}
