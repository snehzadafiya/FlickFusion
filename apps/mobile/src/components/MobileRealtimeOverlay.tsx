import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SOCKET_EVENTS, type NotificationDto } from '@flickfusion/shared-types';
import { registerMobilePushNotifications } from '../lib/notifications';
import { connectMobileSocket } from '../lib/socket';
import { useMobileVoice } from '../lib/voiceEngine';
import { useMobileAuthStore } from '../store/authStore';

export function MobileRealtimeOverlay() {
  const user = useMobileAuthStore((s) => s.user);
  const [bannerNotif, setBannerNotif] = useState<{ title: string; body: string } | null>(null);

  const {
    activeCall,
    voiceActive,
    isMuted,
    nativeAudioSupported,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
  } = useMobileVoice({
    currentUserId: user?.id ?? null,
  });

  useEffect(() => {
    if (!user?.id) return;
    void registerMobilePushNotifications();
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    let cleanupSocket: (() => void) | null = null;

    void connectMobileSocket().then((socket) => {
      if (!active || !socket) return;

      const onNotif = (notif: NotificationDto) => {
        if (!notif?.title) return;
        setBannerNotif({
          title: notif.title,
          body: notif.body,
        });
      };

      const onReminder = (payload: { roomName?: string; inviteCode?: string }) => {
        if (!payload?.roomName) return;
        setBannerNotif({
          title: `Watch Party Starting: ${payload.roomName}`,
          body: payload.inviteCode ? `Code ${payload.inviteCode}` : 'Open Rooms tab to join.',
        });
      };

      socket.on(SOCKET_EVENTS.NOTIFICATION_NEW, onNotif);
      socket.on(SOCKET_EVENTS.ROOM_REMINDER, onReminder);

      cleanupSocket = () => {
        socket.off(SOCKET_EVENTS.NOTIFICATION_NEW, onNotif);
        socket.off(SOCKET_EVENTS.ROOM_REMINDER, onReminder);
      };
    });

    return () => {
      active = false;
      cleanupSocket?.();
    };
  }, [user?.id]);

  if (!user) return null;
  if (!activeCall && !bannerNotif) return null;

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        top: 46,
        left: 12,
        right: 12,
        zIndex: 50,
        gap: 8,
      }}
    >
      {activeCall && activeCall.watchRoomId === null && (
        <View
          style={{
            borderRadius: 16,
            backgroundColor: '#131625',
            borderWidth: 1,
            borderColor: '#8B5CF6',
            padding: 12,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#F8FAFC', fontSize: 13, fontWeight: '700' }}>
                {activeCall.status === 'RINGING'
                  ? activeCall.initiatorId === user.id
                    ? 'Calling...'
                    : `Incoming Call from ${activeCall.initiator.displayName}`
                  : 'Voice Call Connected'}
              </Text>
              <Text style={{ color: '#94A3B8', fontSize: 11 }}>
                {nativeAudioSupported
                  ? 'WebRTC Native Audio Active'
                  : 'Expo Go Signaling (Audio active in Custom Dev Build)'}
              </Text>
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            {activeCall.status === 'RINGING' && activeCall.initiatorId !== user.id ? (
              <>
                <Pressable
                  onPress={() => void acceptCall(activeCall.id)}
                  style={{
                    flex: 1,
                    borderRadius: 10,
                    backgroundColor: '#22C55E',
                    paddingVertical: 8,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>Accept</Text>
                </Pressable>
                <Pressable
                  onPress={() => void declineCall(activeCall.id)}
                  style={{
                    flex: 1,
                    borderRadius: 10,
                    backgroundColor: '#EF4444',
                    paddingVertical: 8,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>Decline</Text>
                </Pressable>
              </>
            ) : (
              <>
                {voiceActive && (
                  <Pressable
                    onPress={toggleMute}
                    style={{
                      flex: 1,
                      borderRadius: 10,
                      backgroundColor: '#1C2033',
                      paddingVertical: 8,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ color: '#F8FAFC', fontSize: 12, fontWeight: '600' }}>
                      {isMuted ? 'Unmute' : 'Mute'}
                    </Text>
                  </Pressable>
                )}
                <Pressable
                  onPress={() => void endCall()}
                  style={{
                    flex: 1,
                    borderRadius: 10,
                    backgroundColor: '#EF4444',
                    paddingVertical: 8,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>End Call</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      )}

      {bannerNotif && (
        <View
          style={{
            borderRadius: 14,
            backgroundColor: '#1C2033',
            borderWidth: 1,
            borderColor: 'rgba(236,72,153,0.45)',
            paddingHorizontal: 12,
            paddingVertical: 10,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#F8FAFC', fontSize: 12, fontWeight: '700' }} numberOfLines={1}>
              {bannerNotif.title}
            </Text>
            <Text style={{ color: '#94A3B8', fontSize: 11 }} numberOfLines={2}>
              {bannerNotif.body}
            </Text>
          </View>
          <Pressable
            onPress={() => setBannerNotif(null)}
            style={{
              borderRadius: 8,
              backgroundColor: 'rgba(255,255,255,0.08)',
              paddingHorizontal: 8,
              paddingVertical: 4,
            }}
          >
            <Text style={{ color: '#94A3B8', fontSize: 11 }}>Dismiss</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
