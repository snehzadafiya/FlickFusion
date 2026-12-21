import { useCallback, useEffect, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import type { NotificationDto } from '@flickfusion/shared-types';
import { mobileApiClient } from '../lib/api';
import { registerMobilePushNotifications } from '../lib/notifications';

export function MobileNotificationsCard({
  onUnreadCountChange,
}: {
  onUnreadCountChange?: (count: number) => void;
} = {}) {
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pushEnabled, setPushEnabled] = useState(true);
  const [pushHint, setPushHint] = useState<string | null>(null);

  const loadNotifications = useCallback(async () => {
    try {
      const [notifRes, settingsRes] = await Promise.all([
        mobileApiClient.notifications.list({ limit: 8 }),
        mobileApiClient.settings.get(),
      ]);
      setNotifications(notifRes.notifications);
      setUnreadCount(notifRes.unreadCount);
      onUnreadCountChange?.(notifRes.unreadCount);
      setPushEnabled(settingsRes.preferences.pushNotifications);
    } catch {
      // Ignore transient load error
    }
  }, [onUnreadCountChange]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const handleTogglePush = async (enabled: boolean) => {
    setPushEnabled(enabled);
    try {
      await mobileApiClient.settings.update({ pushNotifications: enabled });
      if (enabled) {
        const reg = await registerMobilePushNotifications();
        setPushHint(reg.registered ? 'Expo Push token active.' : reg.reason ?? null);
      } else {
        setPushHint('Push notifications paused.');
      }
    } catch {
      setPushHint('Could not update notification preferences.');
    }
  };

  return (
    <View className="gap-3 rounded-3xl border border-white/15 bg-[#131625] p-5">
      <View className="flex-row items-center justify-between">
        <Text className="text-base font-bold text-[#F8FAFC]">
          Notifications ({unreadCount} unread)
        </Text>
        <View className="flex-row gap-2">
          {unreadCount > 0 && (
            <Pressable
              onPress={() =>
                void mobileApiClient.notifications
                  .markAllRead()
                  .then(() => loadNotifications())
              }
              className="rounded-lg bg-[#8B5CF6]/20 px-2.5 py-1"
            >
              <Text className="text-[11px] font-semibold text-[#D8B4FE]">Mark all read</Text>
            </Pressable>
          )}
          <Pressable
            onPress={() => void loadNotifications()}
            className="rounded-lg border border-white/10 bg-[#1C2033] px-2.5 py-1"
          >
            <Text className="text-[11px] text-[#CBD5E1]">↻</Text>
          </Pressable>
        </View>
      </View>

      <View className="flex-row items-center justify-between border-b border-white/10 pb-3">
        <View className="flex-1 pr-3">
          <Text className="text-xs font-semibold text-[#F8FAFC]">Push & Alert Delivery</Text>
          {pushHint && <Text className="mt-0.5 text-[11px] text-[#CBD5E1]">{pushHint}</Text>}
        </View>
        <Switch
          value={pushEnabled}
          onValueChange={(v) => void handleTogglePush(v)}
          trackColor={{ false: '#1C2033', true: '#8B5CF6' }}
        />
      </View>

      {notifications.length === 0 ? (
        <Text className="text-xs text-[#CBD5E1]">No recent alerts or watch party reminders.</Text>
      ) : (
        <View className="gap-2">
          {notifications.map((n) => (
            <View
              key={n.id}
              className={`rounded-xl p-3 ${
                n.readAt ? 'bg-[#1C2033]/60' : 'bg-[#8B5CF6]/15 border border-[#8B5CF6]/30'
              }`}
            >
              <View className="flex-row items-start justify-between gap-2">
                <View className="flex-1">
                  <Text className="text-xs font-bold text-[#F8FAFC]">{n.title}</Text>
                  <Text className="mt-0.5 text-[11px] text-[#CBD5E1]">{n.body}</Text>
                </View>
                <View className="flex-row gap-2">
                  {!n.readAt && (
                    <Pressable
                      onPress={() =>
                        void mobileApiClient.notifications
                          .markRead(n.id)
                          .then(() => loadNotifications())
                      }
                    >
                      <Text className="text-[11px] font-semibold text-[#4ADE80]">Read</Text>
                    </Pressable>
                  )}
                  <Pressable
                    onPress={() =>
                      void mobileApiClient.notifications
                        .remove(n.id)
                        .then(() => loadNotifications())
                    }
                  >
                    <Text className="text-[11px] text-[#EF4444]">Del</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
