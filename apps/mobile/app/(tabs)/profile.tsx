import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlickFusionApiError } from '@flickfusion/api-client';
import type { PresenceStatus, SessionDeviceDto } from '@flickfusion/shared-types';
import { MobileNotificationsCard } from '../../src/components/MobileNotificationsCard';
import { mobileApiClient } from '../../src/lib/api';
import { useMobileAuthStore } from '../../src/store/authStore';

export default function MobileProfileScreen() {
  const router = useRouter();
  const { user, setAuthUser, updatePresenceLocal, logout, logoutAll } = useMobileAuthStore();

  const [displayName, setDisplayName] = useState(user?.profile.displayName ?? '');
  const [bio, setBio] = useState(user?.profile.bio ?? '');
  const [sessions, setSessions] = useState<SessionDeviceDto[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.profile.displayName);
    setBio(user.profile.bio ?? '');
    mobileApiClient.devices
      .list()
      .then((res) => setSessions(res.sessions))
      .catch(() => undefined);
  }, [user]);

  if (!user) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-[#0B0D17] px-6">
        <View className="w-full rounded-3xl border border-white/10 bg-[#131625] p-6">
          <Text className="text-xl font-bold text-[#F8FAFC]">Your Profile</Text>
          <Text className="mt-1.5 text-sm text-[#94A3B8]">
            Sign in to edit your bio, upload an avatar, and manage active devices.
          </Text>
          <Pressable
            onPress={() => router.push('/(auth)/login')}
            className="mt-5 items-center rounded-xl bg-[#8B5CF6] py-3.5"
          >
            <Text className="text-sm font-semibold text-white">Sign In</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const handleSaveProfile = async () => {
    try {
      const res = await mobileApiClient.users.updateMyProfile({
        displayName,
        bio: bio.trim() ? bio.trim() : null,
      });
      setAuthUser(res.user);
      setStatusMessage('Profile updated.');
    } catch (err) {
      setStatusMessage(err instanceof FlickFusionApiError ? err.message : 'Update failed');
    }
  };

  const handlePickAvatar = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    const formData = new FormData();
    formData.append('avatar', {
      uri: asset.uri,
      name: 'avatar.jpg',
      type: asset.mimeType ?? 'image/jpeg',
    } as unknown as Blob);
    try {
      const res = await mobileApiClient.users.uploadAvatar(formData);
      setAuthUser({ ...user, profile: res.profile });
      setStatusMessage('Avatar updated.');
    } catch (err) {
      setStatusMessage(err instanceof FlickFusionApiError ? err.message : 'Avatar upload failed');
    }
  };

  const handleToggleOnline = async (next: boolean) => {
    const status: PresenceStatus = next ? 'ONLINE' : 'OFFLINE';
    try {
      const res = await mobileApiClient.users.updateStatus({ presenceStatus: status });
      updatePresenceLocal(res.profile.presenceStatus);
    } catch {
      setStatusMessage('Could not update status.');
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-[#0B0D17]">
      <ScrollView contentContainerClassName="gap-4 px-5 py-5 pb-10">
        <View className="rounded-3xl border border-white/10 bg-[#131625] p-5">
          <Text className="text-xl font-bold text-[#F8FAFC]">{user.profile.displayName}</Text>
          <Text className="text-xs text-[#94A3B8]">
            @{user.username} · {user.email}
          </Text>
          {statusMessage && <Text className="mt-2 text-xs text-[#22C55E]">{statusMessage}</Text>}

          <Pressable
            onPress={() => void handlePickAvatar()}
            className="mt-4 items-center rounded-xl bg-[#1C2033] py-2.5"
          >
            <Text className="text-xs font-semibold text-[#F8FAFC]">Change Profile Picture</Text>
          </Pressable>
        </View>

        <View className="gap-3 rounded-3xl border border-white/10 bg-[#131625] p-5">
          <Text className="text-base font-bold text-[#F8FAFC]">Profile & Presence</Text>
          <TextInput
            value={displayName}
            onChangeText={setDisplayName}
            placeholder="Display Name"
            placeholderTextColor="#64748B"
            className="rounded-xl border border-white/10 bg-[#1C2033] px-3.5 py-2.5 text-sm text-[#F8FAFC]"
          />
          <TextInput
            value={bio}
            onChangeText={setBio}
            placeholder="Biography"
            placeholderTextColor="#64748B"
            multiline
            className="rounded-xl border border-white/10 bg-[#1C2033] px-3.5 py-2.5 text-sm text-[#F8FAFC]"
          />
          <Pressable
            onPress={() => void handleSaveProfile()}
            className="items-center rounded-xl bg-[#8B5CF6] py-3"
          >
            <Text className="text-xs font-semibold text-white">Save Profile</Text>
          </Pressable>

          <View className="flex-row items-center justify-between border-t border-white/10 pt-3">
            <Text className="text-xs text-[#F8FAFC]">Show as Online</Text>
            <Switch
              value={user.profile.presenceStatus === 'ONLINE'}
              onValueChange={(v) => void handleToggleOnline(v)}
              trackColor={{ false: '#1C2033', true: '#22C55E' }}
            />
          </View>
        </View>

        <MobileNotificationsCard />

        <View className="gap-2.5 rounded-3xl border border-white/10 bg-[#131625] p-5">
          <Text className="text-base font-bold text-[#F8FAFC]">
            Connected Devices ({sessions.length})
          </Text>
          {sessions.map((s) => (
            <View
              key={s.id}
              className="flex-row items-center justify-between rounded-xl bg-[#1C2033] p-3"
            >
              <View>
                <Text className="text-xs font-semibold text-[#F8FAFC]">{s.deviceName}</Text>
                <Text className="text-[11px] text-[#94A3B8]">
                  {s.platform} {s.isCurrent ? '· This device' : ''}
                </Text>
              </View>
              {!s.isCurrent && (
                <Pressable
                  onPress={() =>
                    void mobileApiClient.devices
                      .revoke(s.id)
                      .then(() => setSessions((prev) => prev.filter((item) => item.id !== s.id)))
                  }
                >
                  <Text className="text-xs font-semibold text-[#EF4444]">Revoke</Text>
                </Pressable>
              )}
            </View>
          ))}
        </View>

        <View className="gap-2.5">
          <Pressable
            onPress={() => void logout().then(() => router.replace('/(auth)/login'))}
            className="items-center rounded-xl bg-[#1C2033] py-3.5"
          >
            <Text className="text-sm font-semibold text-[#F8FAFC]">Sign Out</Text>
          </Pressable>
          <Pressable
            onPress={() => void logoutAll().then(() => router.replace('/(auth)/login'))}
            className="items-center rounded-xl bg-[#EF4444]/15 py-3.5"
          >
            <Text className="text-sm font-semibold text-[#FCA5A5]">Sign Out All Devices</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
