import { Pressable, Text, View } from 'react-native';
import type { WatchRoomDto } from '@flickfusion/shared-types';
import { mobileApiClient } from '../lib/api';

export function MobileRoomsDiscoverySection({
  currentUserId,
  upcomingRooms,
  publicRooms,
  onEnterRoom,
  onRefresh,
  onStatus,
}: {
  currentUserId: string;
  upcomingRooms: WatchRoomDto[];
  publicRooms: WatchRoomDto[];
  onEnterRoom: (roomId: string) => void;
  onRefresh: () => Promise<void> | void;
  onStatus: (msg: string) => void;
}) {
  return (
    <>
      {upcomingRooms.length > 0 && (
        <View className="gap-2.5">
          <Text className="text-sm font-bold text-[#F8FAFC]">Upcoming Watch Parties</Text>
          {upcomingRooms.map((room) => (
            <View
              key={room.id}
              className="gap-2 rounded-2xl border border-[#EC4899]/30 bg-[#131625] p-3.5"
            >
              <View className="flex-row items-center justify-between gap-2">
                <Text className="flex-1 text-sm font-bold text-[#F8FAFC]" numberOfLines={1}>
                  {room.name}
                </Text>
                <Text className="rounded-full bg-[#EC4899]/20 px-2 py-0.5 text-[10px] font-semibold text-[#EC4899]">
                  Scheduled
                </Text>
              </View>
              {room.scheduledFor && (
                <Text className="text-[11px] text-[#A855F7]">
                  Starts {new Date(room.scheduledFor).toLocaleString()} · {room.inviteCode}
                </Text>
              )}
              <View className="flex-row gap-2 pt-1">
                {room.hostId === currentUserId ? (
                  <>
                    <Pressable
                      onPress={() =>
                        void mobileApiClient.rooms
                          .startScheduled(room.id)
                          .then((res) => onEnterRoom(res.room.id))
                          .catch(() => onStatus('Could not start scheduled watch party.'))
                      }
                      className="rounded-xl bg-[#8B5CF6] px-3 py-1.5"
                    >
                      <Text className="text-xs font-semibold text-white">Start Now</Text>
                    </Pressable>
                    <Pressable
                      onPress={() =>
                        void mobileApiClient.rooms
                          .sendReminder(room.id)
                          .then((res) => {
                            onStatus(`Sent reminder to ${res.notifiedCount} member(s).`);
                            void onRefresh();
                          })
                          .catch(() => onStatus('Could not send room reminder.'))
                      }
                      className="rounded-xl bg-[#1C2033] px-3 py-1.5"
                    >
                      <Text className="text-xs font-semibold text-[#F8FAFC]">Remind</Text>
                    </Pressable>
                  </>
                ) : (
                  <Pressable
                    onPress={() => onEnterRoom(room.id)}
                    className="rounded-xl bg-[#8B5CF6] px-3 py-1.5"
                  >
                    <Text className="text-xs font-semibold text-white">Open Waiting Room</Text>
                  </Pressable>
                )}
              </View>
            </View>
          ))}
        </View>
      )}

      {publicRooms.length > 0 && (
        <View className="gap-2.5">
          <Text className="text-sm font-bold text-[#F8FAFC]">Public Watch Parties</Text>
          {publicRooms.map((room) => (
            <Pressable
              key={room.id}
              onPress={() => onEnterRoom(room.id)}
              className="rounded-2xl border border-white/10 bg-[#131625] p-3.5"
            >
              <View className="flex-row items-center justify-between gap-2">
                <Text className="flex-1 text-sm font-bold text-[#F8FAFC]" numberOfLines={1}>
                  {room.name}
                </Text>
                <Text className="rounded-full bg-[#22C55E]/15 px-2 py-0.5 text-[10px] font-semibold text-[#22C55E]">
                  Public
                </Text>
              </View>
              <Text className="mt-1 text-xs text-[#A855F7]">
                {room.participants.length}/{room.maxParticipants} watching · {room.inviteCode}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </>
  );
}
