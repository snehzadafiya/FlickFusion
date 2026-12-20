import { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SOCKET_EVENTS, type HomeFeedDto } from '@flickfusion/shared-types';
import { FlickFusionLogo } from '../../src/components/FlickFusionLogo';
import { mobileApiClient } from '../../src/lib/api';
import { connectMobileSocket } from '../../src/lib/socket';
import { useMobileAuthStore } from '../../src/store/authStore';

const SAMPLE_HOME_SHELVES = [
  {
    title: 'Continue Watching',
    sampleTitle: 'Sintel — Open Movie Archive (Sample)',
    note: 'Upload or link your laptop media host in Library to resume real videos.',
  },
  {
    title: 'Recently Added',
    sampleTitle: 'Tears of Steel — LAN Media Preview',
    note: 'Laptop-to-mobile indexed videos appear here automatically.',
  },
  {
    title: 'Recommended For You',
    sampleTitle: 'Cosmos Laundromat (Sample)',
    note: 'TF-IDF & collaborative recommendations arrive in Phase 5.',
  },
  {
    title: 'Active Watch Parties',
    sampleTitle: 'Friday Indie Night · 4 Watching (Sample)',
    note: 'Socket.IO synced rooms arrive in Phase 3.',
  },
] as const;

export default function MobileHomeScreen() {
  const router = useRouter();
  const user = useMobileAuthStore((s) => s.user);
  const [showSamplePreviews, setShowSamplePreviews] = useState(true);
  const [feed, setFeed] = useState<HomeFeedDto | null>(null);

  const loadHomeFeed = useCallback(() => {
    if (!user) return;
    mobileApiClient.media
      .homeFeed()
      .then((res) => setFeed(res))
      .catch(() => undefined);
  }, [user]);

  useEffect(() => {
    loadHomeFeed();
  }, [loadHomeFeed]);

  useFocusEffect(
    useCallback(() => {
      loadHomeFeed();
    }, [loadHomeFeed]),
  );

  useEffect(() => {
    if (!user) return;
    let mounted = true;
    let cleanupSocket: (() => void) | null = null;

    void connectMobileSocket().then((socket) => {
      if (!mounted || !socket) return;
      const onRoomClosed = (payload: { roomId?: string }) => {
        if (payload?.roomId) {
          setFeed((prev) =>
            prev
              ? {
                  ...prev,
                  activeRooms: (prev.activeRooms ?? []).filter((r) => r.id !== payload.roomId),
                }
              : prev,
          );
        }
        loadHomeFeed();
      };
      const onRoomChanged = () => {
        loadHomeFeed();
      };
      socket.on(SOCKET_EVENTS.ROOM_CLOSED, onRoomClosed);
      socket.on(SOCKET_EVENTS.ROOM_UPDATED, onRoomChanged);
      socket.on('room:invitation', onRoomChanged);

      cleanupSocket = () => {
        socket.off(SOCKET_EVENTS.ROOM_CLOSED, onRoomClosed);
        socket.off(SOCKET_EVENTS.ROOM_UPDATED, onRoomChanged);
        socket.off('room:invitation', onRoomChanged);
      };
    });

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        loadHomeFeed();
      }
    });

    return () => {
      mounted = false;
      appSub.remove();
      cleanupSocket?.();
    };
  }, [user, loadHomeFeed]);

  return (
    <SafeAreaView className="flex-1 bg-[#0B0D17]">
      <ScrollView contentContainerClassName="gap-5 px-4 py-4 pb-8">
        <View className="flex-row items-center justify-between">
          <FlickFusionLogo size={34} showWordmark />
          {!user ? (
            <Pressable
              onPress={() => router.push('/(auth)/login')}
              className="rounded-xl bg-[#8B5CF6] px-3.5 py-2"
            >
              <Text className="text-xs font-semibold text-white">Sign In</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => router.push('/(tabs)/profile')}
              className="rounded-full bg-[#1C2033] px-3 py-1.5"
            >
              <Text className="text-xs font-semibold text-[#A855F7]">@{user.username}</Text>
            </Pressable>
          )}
        </View>

        <View className="rounded-3xl border border-white/10 bg-[#131625] p-5">
          <Text className="text-xs font-semibold uppercase tracking-wider text-[#EC4899]">
            Watch Together. Stay Connected.
          </Text>
          <Text className="mt-2 text-2xl font-bold text-[#F8FAFC]">
            Welcome, {user?.profile.displayName ?? 'Guest Explorer'}
          </Text>
          <Text className="mt-1.5 text-xs leading-5 text-[#94A3B8]">
            Phase 2 streaming is ready: play phone videos, pair with your Windows laptop over
            Wi-Fi, and sync watch progress.
          </Text>

          <View className="mt-4 flex-row items-center justify-between border-t border-white/10 pt-3">
            <Text className="text-xs text-[#94A3B8]">Show labelled sample previews</Text>
            <Switch
              value={showSamplePreviews}
              onValueChange={setShowSamplePreviews}
              trackColor={{ false: '#1C2033', true: '#8B5CF6' }}
            />
          </View>
        </View>

        {feed && feed.continueWatching.length > 0 && (
          <View className="gap-2">
            <Text className="text-base font-bold text-[#F8FAFC]">Continue Watching</Text>
            {feed.continueWatching.map((entry) => (
              <Pressable
                key={entry.id}
                onPress={() =>
                  router.push({ pathname: '/watch/[id]', params: { id: entry.media.id } })
                }
                className="rounded-2xl border border-white/10 bg-[#1C2033] p-4"
              >
                <Text className="text-sm font-semibold text-[#F8FAFC]">{entry.media.title}</Text>
                <Text className="mt-1 text-xs text-[#A855F7]">
                  Resume at {entry.positionSec}s
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        {feed && feed.recentlyAdded.length > 0 && (
          <View className="gap-2">
            <Text className="text-base font-bold text-[#F8FAFC]">Recently Added</Text>
            {feed.recentlyAdded.map((item) => (
              <Pressable
                key={item.id}
                onPress={() => router.push({ pathname: '/watch/[id]', params: { id: item.id } })}
                className="rounded-2xl border border-white/10 bg-[#1C2033] p-4"
              >
                <Text className="text-sm font-semibold text-[#F8FAFC]">{item.title}</Text>
                <Text className="mt-1 text-xs text-[#94A3B8]">
                  {item.sources[0]?.sourceType === 'LOCAL_HOST' ? 'Laptop LAN' : 'Library'}
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        {feed && feed.recommended && feed.recommended.length > 0 && (
          <View className="gap-2">
            <Text className="text-base font-bold text-[#F8FAFC]">Recommended For You</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View className="flex-row gap-3">
                {feed.recommended.map((rec) => (
                  <Pressable
                    key={rec.media.id}
                    onPress={() =>
                      router.push({ pathname: '/watch/[id]', params: { id: rec.media.id } })
                    }
                    className="w-48 rounded-2xl border border-white/10 bg-[#1C2033] p-3.5"
                  >
                    <Text className="text-[10px] font-semibold uppercase text-[#A855F7]">
                      {rec.strategy === 'cold-start' ? 'Starter Pick' : 'AI Match'}
                    </Text>
                    <Text className="mt-1 text-sm font-bold text-[#F8FAFC]" numberOfLines={1}>
                      {rec.media.title}
                    </Text>
                    <Text className="mt-1 text-[11px] text-[#94A3B8]" numberOfLines={2}>
                      {rec.reason}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          </View>
        )}

        {feed && feed.activeRooms && feed.activeRooms.length > 0 && (
          <View className="gap-2">
            <Text className="text-base font-bold text-[#F8FAFC]">Active Watch Parties</Text>
            {feed.activeRooms.slice(0, 5).map((room) => (
              <Pressable
                key={room.id}
                onPress={() => router.push({ pathname: '/room/[id]', params: { id: room.id } })}
                className="rounded-2xl border border-white/10 bg-[#1C2033] p-4"
              >
                <Text className="text-sm font-semibold text-[#F8FAFC]">{room.name}</Text>
                <Text className="mt-1 text-xs text-[#A855F7]">
                  {room.participants.length}/{room.maxParticipants} watching · {room.inviteCode}
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        {SAMPLE_HOME_SHELVES.map((shelf) => {
          if (
            (shelf.title === 'Continue Watching' && (feed?.continueWatching.length ?? 0) > 0) ||
            (shelf.title === 'Recently Added' && (feed?.recentlyAdded.length ?? 0) > 0) ||
            (shelf.title === 'Active Watch Parties' && (feed?.activeRooms?.length ?? 0) > 0) ||
            (shelf.title === 'Recommended For You' && (feed?.recommended?.length ?? 0) > 0)
          ) {
            return null;
          }
          return (
            <View key={shelf.title} className="gap-2">
              <Text className="text-base font-bold text-[#F8FAFC]">{shelf.title}</Text>
              <View className="rounded-2xl border border-white/10 bg-[#1C2033] p-4">
                {showSamplePreviews ? (
                  <>
                    <View className="self-start rounded-full bg-amber-500/15 px-2.5 py-0.5">
                      <Text className="text-[10px] font-semibold uppercase text-amber-300">
                        Sample Preview
                      </Text>
                    </View>
                    <Text className="mt-2 text-sm font-semibold text-[#F8FAFC]">
                      {shelf.sampleTitle}
                    </Text>
                    <Text className="mt-1 text-xs text-[#94A3B8]">{shelf.note}</Text>
                  </>
                ) : (
                  <Text className="text-xs text-[#94A3B8]">{shelf.note}</Text>
                )}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}
