import { useCallback, useEffect, useState } from 'react';
import { AppState, Image, Modal, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatDuration } from '@flickfusion/config';
import { SOCKET_EVENTS, type HomeFeedDto } from '@flickfusion/shared-types';
import { FlickFusionLogo } from '../../src/components/FlickFusionLogo';
import { MobileNotificationsCard } from '../../src/components/MobileNotificationsCard';
import { mobileApiClient, resolveMobileAssetUrl } from '../../src/lib/api';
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
    note: 'Personalized picks appear here once you watch or favourite videos.',
  },
  {
    title: 'Active Watch Parties',
    sampleTitle: 'Friday Indie Night · 4 Watching (Sample)',
    note: 'Create or join synchronized cinema rooms with voice and chat.',
  },
] as const;

export default function MobileHomeScreen() {
  const router = useRouter();
  const user = useMobileAuthStore((s) => s.user);
  const [showSamplePreviews, setShowSamplePreviews] = useState(true);
  const [feed, setFeed] = useState<HomeFeedDto | null>(null);
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);

  const loadHomeFeed = useCallback(() => {
    if (!user) return;
    mobileApiClient.media
      .homeFeed()
      .then((res) => setFeed(res))
      .catch(() => undefined);
    mobileApiClient.notifications
      .list({ limit: 8 })
      .then((res) => setUnreadNotifs(res.unreadCount))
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
      const onNotifNew = () => {
        loadHomeFeed();
      };
      socket.on(SOCKET_EVENTS.ROOM_CLOSED, onRoomClosed);
      socket.on(SOCKET_EVENTS.ROOM_UPDATED, onRoomChanged);
      socket.on(SOCKET_EVENTS.NOTIFICATION_NEW, onNotifNew);
      socket.on('room:invitation', onRoomChanged);

      cleanupSocket = () => {
        socket.off(SOCKET_EVENTS.ROOM_CLOSED, onRoomClosed);
        socket.off(SOCKET_EVENTS.ROOM_UPDATED, onRoomChanged);
        socket.off(SOCKET_EVENTS.NOTIFICATION_NEW, onNotifNew);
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
    <SafeAreaView
      edges={['top']}
      className="flex-1 bg-[#0B0D17]"
      style={{ flex: 1, backgroundColor: '#0B0D17' }}
    >
      <ScrollView contentContainerClassName="gap-5 px-4 py-4 pb-8">
        <View className="flex-row items-center justify-between gap-2">
          <FlickFusionLogo size={34} showWordmark />
          {!user ? (
            <Pressable
              onPress={() => router.push('/(auth)/login')}
              className="rounded-xl bg-[#8B5CF6] px-3.5 py-2"
            >
              <Text className="text-xs font-semibold text-white">Sign In</Text>
            </Pressable>
          ) : (
            <View className="flex-row items-center gap-1.5">
              <Pressable
                onPress={() => setShowNotifications(true)}
                hitSlop={8}
                className="relative rounded-full border border-white/15 bg-[#1C2033] px-2.5 py-1.5"
              >
                <Text className="text-xs font-semibold text-[#F8FAFC]">🔔</Text>
                {unreadNotifs > 0 && (
                  <View className="absolute -right-1 -top-1 min-w-[16px] items-center justify-center rounded-full bg-[#EC4899] px-1">
                    <Text className="text-[10px] font-bold text-white">
                      {unreadNotifs > 9 ? '9+' : unreadNotifs}
                    </Text>
                  </View>
                )}
              </Pressable>
              <Pressable
                onPress={() => router.push('/(tabs)/rooms')}
                className="rounded-full bg-[#8B5CF6]/25 px-2.5 py-1.5"
              >
                <Text className="text-xs font-semibold text-[#D8B4FE]">+ Room</Text>
              </Pressable>
              <Pressable
                onPress={() => router.push('/(tabs)/profile')}
                className="max-w-[96px] rounded-full border border-white/10 bg-[#1C2033] px-2.5 py-1.5"
              >
                <Text className="text-xs font-semibold text-[#D8B4FE]" numberOfLines={1}>
                  @{user.username}
                </Text>
              </Pressable>
            </View>
          )}
        </View>

        <View className="rounded-3xl border border-white/15 bg-[#131625] p-5">
          <Text className="text-xs font-semibold uppercase tracking-wider text-[#F472B6]">
            Watch Together. Stay Connected.
          </Text>
          <Text className="mt-2 text-2xl font-bold text-[#F8FAFC]">
            Welcome, {user?.profile.displayName ?? 'Guest Explorer'}
          </Text>
          <Text className="mt-1.5 text-xs leading-5 text-[#CBD5E1]">
            Play phone videos, pair with your Windows laptop over Wi-Fi, stream with AI subtitles,
            and host synchronized watch parties with friends.
          </Text>

          <View className="mt-4 flex-row items-center justify-between border-t border-white/10 pt-3">
            <Text className="text-xs text-[#CBD5E1]">Show labelled sample previews</Text>
            <Switch
              value={showSamplePreviews}
              onValueChange={setShowSamplePreviews}
              trackColor={{ false: '#1C2033', true: '#8B5CF6' }}
            />
          </View>
        </View>

        {feed && feed.continueWatching.length > 0 && (
          <View className="gap-2.5">
            <Text className="text-base font-bold text-[#F8FAFC]">Continue Watching</Text>
            {feed.continueWatching.map((entry) => {
              const thumb = resolveMobileAssetUrl(entry.media.thumbnailUrl);
              const totalSec = entry.durationSec || entry.media.durationSec || 0;
              const pct =
                totalSec > 0
                  ? Math.min(100, Math.max(4, Math.round((entry.positionSec / totalSec) * 100)))
                  : 0;
              return (
                <Pressable
                  key={entry.id}
                  onPress={() =>
                    router.push({ pathname: '/watch/[id]', params: { id: entry.media.id } })
                  }
                  className="flex-row items-center gap-3 rounded-2xl border border-white/15 bg-[#1C2033] p-3"
                >
                  {thumb ? (
                    <Image
                      source={{ uri: thumb }}
                      style={{ width: 92, height: 56, borderRadius: 10, backgroundColor: '#0B0D17' }}
                      resizeMode="cover"
                    />
                  ) : (
                    <View className="h-[56px] w-[92px] items-center justify-center rounded-[10px] bg-[#0B0D17]">
                      <Text className="text-xs font-bold text-[#D8B4FE]">▶ Play</Text>
                    </View>
                  )}
                  <View className="flex-1">
                    <Text className="text-sm font-semibold text-[#F8FAFC]" numberOfLines={1}>
                      {entry.media.title}
                    </Text>
                    <Text className="mt-0.5 text-xs font-medium text-[#D8B4FE]">
                      Resume at {formatDuration(entry.positionSec)}
                      {totalSec > 0 ? ` · ${pct}%` : ''}
                    </Text>
                    {totalSec > 0 && (
                      <View className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <View
                          className="h-full rounded-full bg-[#EC4899]"
                          style={{ width: `${pct}%` }}
                        />
                      </View>
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}

        {feed && feed.recentlyAdded.length > 0 && (
          <View className="gap-2.5">
            <Text className="text-base font-bold text-[#F8FAFC]">Recently Added</Text>
            {feed.recentlyAdded.map((item) => {
              const thumb = resolveMobileAssetUrl(item.thumbnailUrl);
              return (
                <Pressable
                  key={item.id}
                  onPress={() => router.push({ pathname: '/watch/[id]', params: { id: item.id } })}
                  className="flex-row items-center gap-3 rounded-2xl border border-white/15 bg-[#1C2033] p-3"
                >
                  {thumb ? (
                    <Image
                      source={{ uri: thumb }}
                      style={{ width: 84, height: 52, borderRadius: 10, backgroundColor: '#0B0D17' }}
                      resizeMode="cover"
                    />
                  ) : (
                    <View className="h-[52px] w-[84px] items-center justify-center rounded-[10px] bg-[#0B0D17]">
                      <Text className="text-xs font-bold text-[#D8B4FE]">Video</Text>
                    </View>
                  )}
                  <View className="flex-1">
                    <Text className="text-sm font-semibold text-[#F8FAFC]" numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text className="mt-1 text-xs text-[#CBD5E1]">
                      {item.sources[0]?.sourceType === 'LOCAL_HOST' ? 'Laptop LAN' : 'Library'}
                      {item.durationSec > 0 ? ` · ${formatDuration(item.durationSec)}` : ''}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}

        {feed && feed.recommended && feed.recommended.length > 0 && (
          <View className="gap-2.5">
            <Text className="text-base font-bold text-[#F8FAFC]">Recommended For You</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View className="flex-row gap-3">
                {feed.recommended.map((rec) => (
                  <Pressable
                    key={rec.media.id}
                    onPress={() =>
                      router.push({ pathname: '/watch/[id]', params: { id: rec.media.id } })
                    }
                    className="w-52 rounded-2xl border border-white/15 bg-[#1C2033] p-3.5"
                  >
                    <Text className="text-[10px] font-semibold uppercase text-[#D8B4FE]">
                      {rec.strategy === 'cold-start' ? 'Starter Pick' : 'AI Match'}
                    </Text>
                    <Text className="mt-1 text-sm font-bold text-[#F8FAFC]" numberOfLines={1}>
                      {rec.media.title}
                    </Text>
                    <Text className="mt-1 text-[11px] text-[#CBD5E1]" numberOfLines={2}>
                      {rec.reason}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          </View>
        )}

        {feed && feed.activeRooms && feed.activeRooms.length > 0 && (
          <View className="gap-2.5">
            <Text className="text-base font-bold text-[#F8FAFC]">Active Watch Parties</Text>
            {feed.activeRooms.slice(0, 5).map((room) => (
              <Pressable
                key={room.id}
                onPress={() => router.push({ pathname: '/room/[id]', params: { id: room.id } })}
                className="rounded-2xl border border-white/15 bg-[#1C2033] p-4"
              >
                <Text className="text-sm font-semibold text-[#F8FAFC]">{room.name}</Text>
                <Text className="mt-1 text-xs font-medium text-[#D8B4FE]">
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

      <Modal
        visible={showNotifications}
        transparent
        animationType="slide"
        onRequestClose={() => setShowNotifications(false)}
      >
        <View
          className="flex-1 justify-end bg-black/75 px-3 pb-6 pt-12"
          style={{
            flex: 1,
            justifyContent: 'flex-end',
            backgroundColor: 'rgba(11, 13, 23, 0.85)',
            paddingHorizontal: 12,
            paddingBottom: 24,
            paddingTop: 48,
          }}
        >
          <View className="max-h-[82%] overflow-hidden rounded-3xl border border-white/15 bg-[#0B0D17] p-3">
            <View className="mb-2 flex-row items-center justify-between px-2 pt-1">
              <Text className="text-sm font-bold text-[#F8FAFC]">Activity & Invitations</Text>
              <Pressable
                onPress={() => setShowNotifications(false)}
                className="rounded-full bg-[#1C2033] px-3 py-1"
              >
                <Text className="text-xs font-semibold text-[#D8B4FE]">Close</Text>
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <MobileNotificationsCard onUnreadCountChange={setUnreadNotifs} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
