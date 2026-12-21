import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlickFusionApiError } from '@flickfusion/api-client';
import {
  SOCKET_EVENTS,
  type MediaItemDto,
  type RoomInvitationDto,
  type WatchRoomDto,
} from '@flickfusion/shared-types';
import { MobileRoomsDiscoverySection } from '../../src/components/MobileRoomsDiscoverySection';
import { mobileApiClient } from '../../src/lib/api';
import { connectMobileSocket } from '../../src/lib/socket';
import { useMobileAuthStore } from '../../src/store/authStore';

export default function MobileRoomsScreen() {
  const router = useRouter();
  const user = useMobileAuthStore((s) => s.user);

  const [rooms, setRooms] = useState<WatchRoomDto[]>([]);
  const [publicRooms, setPublicRooms] = useState<WatchRoomDto[]>([]);
  const [upcomingRooms, setUpcomingRooms] = useState<WatchRoomDto[]>([]);
  const [invitations, setInvitations] = useState<RoomInvitationDto[]>([]);
  const [scheduledMinutes, setScheduledMinutes] = useState(0);
  const [mediaList, setMediaList] = useState<MediaItemDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [visibility, setVisibility] = useState<'PRIVATE' | 'PUBLIC'>('PRIVATE');
  const [selectedMediaId, setSelectedMediaId] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadLobby = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [roomsRes, publicRes, upcomingRes, invRes, libRes] = await Promise.all([
        mobileApiClient.rooms.list(),
        mobileApiClient.rooms.listPublic(),
        mobileApiClient.rooms.listUpcoming(),
        mobileApiClient.rooms.listInvitations(),
        mobileApiClient.media.list({ includeSamples: true, pageSize: 30 }),
      ]);
      setRooms(roomsRes.rooms);
      setPublicRooms(publicRes.rooms);
      setUpcomingRooms(upcomingRes.rooms);
      setInvitations(invRes.invitations);
      setMediaList(libRes.items);
      if (!selectedMediaId && libRes.items[0]) {
        const preferred = libRes.items.find((m) => !m.isSampleDemo) ?? libRes.items[0];
        setSelectedMediaId(preferred.id);
      }
    } catch {
      setStatusMsg('Could not load watch party rooms.');
    } finally {
      setLoading(false);
    }
  }, [user, selectedMediaId]);

  useEffect(() => {
    void loadLobby();
  }, [loadLobby]);

  useFocusEffect(
    useCallback(() => {
      if (user) {
        void loadLobby();
      }
    }, [user, loadLobby]),
  );

  useEffect(() => {
    if (!user) return;
    let mounted = true;
    let cleanupSocket: (() => void) | null = null;

    void connectMobileSocket().then((socket) => {
      if (!mounted || !socket) return;
      const onInvite = () => void loadLobby();
      const onRoomClosed = (payload: { roomId?: string }) => {
        if (payload?.roomId) {
          setRooms((prev) => prev.filter((r) => r.id !== payload.roomId));
        }
        void loadLobby();
      };
      const onRoomUpdated = () => void loadLobby();

      socket.on('room:invitation', onInvite);
      socket.on(SOCKET_EVENTS.ROOM_CLOSED, onRoomClosed);
      socket.on(SOCKET_EVENTS.ROOM_UPDATED, onRoomUpdated);

      cleanupSocket = () => {
        socket.off('room:invitation', onInvite);
        socket.off(SOCKET_EVENTS.ROOM_CLOSED, onRoomClosed);
        socket.off(SOCKET_EVENTS.ROOM_UPDATED, onRoomUpdated);
      };
    });

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void loadLobby();
      }
    });

    return () => {
      mounted = false;
      appSub.remove();
      cleanupSocket?.();
    };
  }, [user, loadLobby]);

  if (!user) {
    return (
      <SafeAreaView
        edges={['top']}
        className="flex-1 bg-[#0B0D17] px-5 py-6"
        style={{ flex: 1, backgroundColor: '#0B0D17', paddingHorizontal: 20, paddingVertical: 24 }}
      >
        <Text className="text-2xl font-bold text-[#F8FAFC]">Watch Parties</Text>
        <View className="mt-4 gap-3 rounded-3xl border border-white/15 bg-[#131625] p-5">
          <Text className="text-base font-semibold text-[#F8FAFC]">
            Synchronized Cinema Rooms
          </Text>
          <Text className="text-xs text-[#CBD5E1]">
            Sign in to host private rooms, join with invite codes, and stay synchronized with
            friends.
          </Text>
          <Pressable
            onPress={() => router.push('/(auth)/login')}
            className="items-center rounded-xl bg-[#8B5CF6] py-3"
          >
            <Text className="text-xs font-semibold text-white">Sign In</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const handleCreate = async () => {
    if (!roomName.trim()) return;
    setStatusMsg(null);
    try {
      const res = await mobileApiClient.rooms.create({
        name: roomName.trim(),
        visibility,
        mediaId: selectedMediaId || undefined,
        password: roomPassword.trim() || undefined,
        maxParticipants: 12,
        scheduledFor:
          scheduledMinutes > 0
            ? new Date(Date.now() + scheduledMinutes * 60_000).toISOString()
            : undefined,
      });
      setRoomName('');
      setRoomPassword('');
      setScheduledMinutes(0);
      setShowCreate(false);
      if (res.room.status === 'SCHEDULED') {
        setStatusMsg(`Watch party scheduled (${res.room.inviteCode})`);
        await loadLobby();
      } else {
        router.push({ pathname: '/room/[id]', params: { id: res.room.id } });
      }
    } catch (err) {
      setStatusMsg(err instanceof FlickFusionApiError ? err.message : 'Unable to create room');
    }
  };

  const handleJoinCode = async () => {
    if (!joinCode.trim()) return;
    setStatusMsg(null);
    try {
      const res = await mobileApiClient.rooms.joinByCode(
        joinCode.trim(),
        joinPassword.trim() || undefined,
      );
      setJoinCode('');
      setJoinPassword('');
      router.push({ pathname: '/room/[id]', params: { id: res.room.id } });
    } catch (err) {
      setStatusMsg(err instanceof FlickFusionApiError ? err.message : 'Unable to join room');
    }
  };

  return (
    <SafeAreaView
      edges={['top']}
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
          contentContainerClassName="gap-4 px-4 py-5 pb-10"
        >
        <View className="flex-row items-center justify-between">
          <Text className="text-2xl font-bold text-[#F8FAFC]">Watch Parties</Text>
          <Pressable
            onPress={() => setShowCreate((v) => !v)}
            className="rounded-xl bg-[#8B5CF6] px-3.5 py-2"
          >
            <Text className="text-xs font-semibold text-white">
              {showCreate ? 'Close' : '+ Create Room'}
            </Text>
          </Pressable>
        </View>

        {statusMsg && (
          <View className="rounded-xl bg-[#EF4444]/20 p-3">
            <Text className="text-xs text-[#FCA5A5]">{statusMsg}</Text>
          </View>
        )}

        {showCreate && (
          <View className="gap-3 rounded-3xl border border-white/15 bg-[#131625] p-4">
            <Text className="text-sm font-bold text-[#F8FAFC]">New Watch Party</Text>
            <TextInput
              value={roomName}
              onChangeText={setRoomName}
              placeholder="Room name (e.g. Friday Night Movie)"
              placeholderTextColor="#94A3B8"
              className="rounded-xl border border-white/15 bg-[#1C2033] px-3.5 py-2.5 text-xs text-[#F8FAFC]"
            />
            <View className="flex-row gap-2">
              {(['PRIVATE', 'PUBLIC'] as const).map((v) => (
                <Pressable
                  key={v}
                  onPress={() => setVisibility(v)}
                  className={`flex-1 items-center rounded-xl py-2 ${
                    visibility === v ? 'bg-[#8B5CF6]' : 'bg-[#1C2033]'
                  }`}
                >
                  <Text className="text-xs font-semibold text-white">{v}</Text>
                </Pressable>
              ))}
            </View>
            {mediaList.length > 0 && (
              <View className="gap-1.5">
                <Text className="text-[11px] text-[#94A3B8]">Pick Library Video:</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View className="flex-row gap-2">
                    {mediaList.slice(0, 8).map((m) => (
                      <Pressable
                        key={m.id}
                        onPress={() => setSelectedMediaId(m.id)}
                        className={`rounded-xl px-3 py-2 ${
                          selectedMediaId === m.id ? 'bg-[#EC4899]' : 'bg-[#1C2033]'
                        }`}
                      >
                        <Text className="text-xs text-white" numberOfLines={1}>
                          {m.title}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              </View>
            )}
            <View className="gap-1.5">
              <Text className="text-xs text-[#94A3B8]">Schedule Watch Party:</Text>
              <View className="flex-row flex-wrap gap-2">
                {[
                  { label: 'Start Now', minutes: 0 },
                  { label: '+15m', minutes: 15 },
                  { label: '+1h', minutes: 60 },
                  { label: '+1d', minutes: 1440 },
                ].map((opt) => (
                  <Pressable
                    key={opt.label}
                    onPress={() => setScheduledMinutes(opt.minutes)}
                    className={`rounded-lg px-3 py-1.5 ${
                      scheduledMinutes === opt.minutes ? 'bg-[#8B5CF6]' : 'bg-[#1C2033]'
                    }`}
                  >
                    <Text className="text-xs font-semibold text-white">{opt.label}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
            <TextInput
              value={roomPassword}
              onChangeText={setRoomPassword}
              placeholder="Optional password"
              placeholderTextColor="#94A3B8"
              secureTextEntry
              className="rounded-xl border border-white/15 bg-[#1C2033] px-3.5 py-2.5 text-xs text-[#F8FAFC]"
            />
            <Pressable
              onPress={() => void handleCreate()}
              className="items-center rounded-xl bg-[#EC4899] py-3"
            >
              <Text className="text-xs font-semibold text-white">Launch Watch Party</Text>
            </Pressable>
          </View>
        )}

        {/* Join by Invite Code */}
        <View className="gap-2.5 rounded-3xl border border-white/15 bg-[#131625] p-4">
          <Text className="text-sm font-bold text-[#F8FAFC]">Join With Room Code</Text>
          <TextInput
            value={joinCode}
            onChangeText={setJoinCode}
            placeholder="Invite code (e.g. FFP-A1B2C3)"
            placeholderTextColor="#94A3B8"
            className="rounded-xl border border-white/15 bg-[#1C2033] px-3.5 py-2.5 text-xs text-[#F8FAFC]"
          />
          <TextInput
            value={joinPassword}
            onChangeText={setJoinPassword}
            placeholder="Password (only if protected)"
            placeholderTextColor="#94A3B8"
            secureTextEntry
            className="rounded-xl border border-white/15 bg-[#1C2033] px-3.5 py-2.5 text-xs text-[#F8FAFC]"
          />
          <Pressable
            onPress={() => void handleJoinCode()}
            className="items-center rounded-xl bg-[#8B5CF6] py-3"
          >
            <Text className="text-xs font-semibold text-white">Join Room</Text>
          </Pressable>
        </View>

        {/* Invitations */}
        {invitations.length > 0 && (
          <View className="gap-2">
            <Text className="text-xs font-bold uppercase text-[#EC4899]">
              Room Invitations ({invitations.length})
            </Text>
            {invitations.map((inv) => (
              <View
                key={inv.id}
                className="gap-2 rounded-2xl border border-white/10 bg-[#1C2033] p-4"
              >
                <Text className="text-sm font-bold text-[#F8FAFC]">{inv.roomName}</Text>
                <Text className="text-xs text-[#94A3B8]">
                  From @{inv.inviter.username} · Code {inv.inviteCode}
                </Text>
                <View className="flex-row gap-2">
                  <Pressable
                    onPress={() =>
                      void mobileApiClient.rooms
                        .respondInvitation(inv.id, true)
                        .then((res) => {
                          if (res.room) {
                            router.push({ pathname: '/room/[id]', params: { id: res.room.id } });
                          }
                        })
                    }
                    className="flex-1 items-center rounded-xl bg-[#22C55E] py-2"
                  >
                    <Text className="text-xs font-semibold text-white">Join</Text>
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      void mobileApiClient.rooms
                        .respondInvitation(inv.id, false)
                        .then(() => loadLobby())
                    }
                    className="flex-1 items-center rounded-xl bg-[#131625] py-2"
                  >
                    <Text className="text-xs text-[#94A3B8]">Decline</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}

        <MobileRoomsDiscoverySection
          currentUserId={user.id}
          upcomingRooms={upcomingRooms}
          publicRooms={publicRooms}
          onEnterRoom={(rId) => router.push({ pathname: '/room/[id]', params: { id: rId } })}
          onRefresh={loadLobby}
          onStatus={setStatusMsg}
        />

        {/* Active Rooms */}
        <View className="gap-2.5">
          <Text className="text-base font-bold text-[#F8FAFC]">Active Rooms</Text>
          {loading ? (
            <ActivityIndicator color="#8B5CF6" />
          ) : rooms.length === 0 ? (
            <View className="rounded-2xl border border-white/10 bg-[#131625] p-5">
              <Text className="text-xs text-[#94A3B8]">
                No active watch party rooms yet. Create one or join by invite code above.
              </Text>
            </View>
          ) : (
            rooms.map((room) => (
              <View
                key={room.id}
                className="rounded-2xl border border-white/10 bg-[#1C2033] p-4"
              >
                <Pressable
                  onPress={() => router.push({ pathname: '/room/[id]', params: { id: room.id } })}
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-semibold text-[#D8B4FE]">{room.visibility}</Text>
                    <Text className="text-xs text-[#CBD5E1]">
                      {room.participants.length}/{room.maxParticipants} viewers
                    </Text>
                  </View>
                  <Text className="mt-1.5 text-base font-bold text-[#F8FAFC]">{room.name}</Text>
                  <Text className="mt-1 text-xs text-[#CBD5E1]">
                    {room.media ? room.media.title : 'Pick video in room'} · {room.inviteCode}
                  </Text>
                </Pressable>
                {room.hostId === user.id && (
                  <View className="mt-3 flex-row justify-end">
                    <Pressable
                      onPress={() =>
                        void mobileApiClient.rooms
                          .close(room.id)
                          .then(() => setRooms((prev) => prev.filter((r) => r.id !== room.id)))
                          .catch(() => setStatusMsg('Could not close watch party room.'))
                      }
                      className="rounded-lg bg-[#EF4444]/20 px-3 py-1.5"
                    >
                      <Text className="text-xs font-semibold text-[#FCA5A5]">End Room</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>
  );
}
