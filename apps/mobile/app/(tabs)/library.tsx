import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlickFusionApiError } from '@flickfusion/api-client';
import { formatDuration } from '@flickfusion/config';
import type { MediaHostDto, MediaItemDto } from '@flickfusion/shared-types';
import { mobileApiClient } from '../../src/lib/api';
import { uploadMobileVideoWithProgress } from '../../src/lib/mobileUpload';
import { useMobileAuthStore } from '../../src/store/authStore';

export default function MobileLibraryScreen() {
  const router = useRouter();
  const user = useMobileAuthStore((s) => s.user);

  const [items, setItems] = useState<MediaItemDto[]>([]);
  const [hosts, setHosts] = useState<MediaHostDto[]>([]);
  const [search, setSearch] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [manualIp, setManualIp] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadLibrary = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [mediaRes, hostsRes] = await Promise.all([
        mobileApiClient.media.list({ search: search.trim() || undefined }),
        mobileApiClient.mediaHosts.list(),
      ]);
      setItems(mediaRes.items);
      setHosts(hostsRes.hosts);
    } catch {
      setStatusMsg('Could not load library from API.');
    } finally {
      setLoading(false);
    }
  }, [user, search]);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const uploadPickedAsset = async (asset: {
    uri: string;
    name?: string | null;
    mimeType?: string | null;
  }) => {
    if (!user) {
      setStatusMsg('Sign in first to upload videos to your server.');
      return;
    }

    setUploading(true);
    setStatusMsg('Uploading video (0%)...');
    try {
      await uploadMobileVideoWithProgress(asset, (pct) => {
        setStatusMsg(`Uploading video (${pct}%)...`);
      });
      setStatusMsg('Uploaded! Processing thumbnail and metadata...');
      await loadLibrary();
    } catch (err) {
      setStatusMsg(
        err instanceof FlickFusionApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Upload failed',
      );
    } finally {
      setUploading(false);
    }
  };

  const handlePickFileVideo = async (uploadToServer: boolean) => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['video/*'],
        copyToCacheDirectory: false,
      });
      if (picked.canceled || !picked.assets[0]) return;
      const asset = picked.assets[0];

      if (!uploadToServer) {
        router.push({
          pathname: '/watch/[id]',
          params: { id: 'local', localUri: asset.uri, localTitle: asset.name },
        });
        return;
      }

      await uploadPickedAsset(asset);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not open video file picker.');
    }
  };

  const handlePickGalleryVideo = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setStatusMsg('Media library permission is required to pick videos from Gallery.');
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['videos'],
        allowsMultipleSelection: false,
      });
      if (picked.canceled || !picked.assets[0]) return;
      const asset = picked.assets[0];
      await uploadPickedAsset({
        uri: asset.uri,
        name: asset.fileName ?? `gallery-video-${Date.now()}.mp4`,
        mimeType: asset.mimeType ?? 'video/mp4',
      });
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not open phone gallery.');
    }
  };

  const handlePairLaptop = async () => {
    if (!user) {
      setStatusMsg('Sign in before pairing with your Windows laptop.');
      return;
    }
    if (!pairingCode.trim()) return;
    try {
      let code = pairingCode.trim();
      let hostIp = manualIp.trim() || undefined;
      let hostPort: number | undefined;

      // Support pasting scanned QR JSON payload or plain pairing code
      if (code.startsWith('{')) {
        const parsed = JSON.parse(code) as {
          pairingCode?: string;
          localIp?: string;
          port?: number;
        };
        code = parsed.pairingCode ?? code;
        hostIp = parsed.localIp ?? hostIp;
        hostPort = parsed.port;
      }

      const res = await mobileApiClient.mediaHosts.pair({
        pairingCode: code,
        hostIp,
        hostPort: hostPort ?? (hostIp ? 4747 : undefined),
        deviceName: 'FlickFusion Mobile',
        platform: 'ANDROID',
      });
      setStatusMsg(`Paired with ${res.host.hostName} (${res.hostBaseUrl})`);
      setPairingCode('');
      await loadLibrary();
    } catch (err) {
      setStatusMsg(err instanceof FlickFusionApiError ? err.message : 'Pairing failed');
    }
  };

  const headerContent = (
    <View className="gap-4 pb-3">
      <Text className="text-2xl font-bold text-[#F8FAFC]">Media Library</Text>

      {statusMsg && (
        <View className="rounded-xl bg-[#8B5CF6]/20 p-3">
          <Text className="text-xs text-[#F8FAFC]">{statusMsg}</Text>
        </View>
      )}

      {/* Local Device Video Actions */}
      <View className="gap-2.5 rounded-3xl border border-white/10 bg-[#131625] p-4">
        <Text className="text-sm font-bold text-[#F8FAFC]">Local Device Videos</Text>
        <View className="flex-row gap-2.5">
          <Pressable
            onPress={() => void handlePickFileVideo(false)}
            disabled={uploading}
            className="flex-1 items-center rounded-xl bg-[#8B5CF6] py-3"
          >
            <Text className="text-xs font-semibold text-white">Play Phone Video</Text>
          </Pressable>
          <Pressable
            onPress={() => void handlePickGalleryVideo()}
            disabled={uploading}
            className="flex-1 items-center rounded-xl bg-[#1C2033] py-3"
          >
            <Text className="text-xs font-semibold text-[#F8FAFC]">
              {uploading ? 'Uploading...' : 'Upload Gallery'}
            </Text>
          </Pressable>
        </View>
        <Pressable
          onPress={() => void handlePickFileVideo(true)}
          disabled={uploading}
          className="items-center rounded-xl border border-white/10 bg-[#1C2033] py-2.5"
        >
          <Text className="text-xs font-semibold text-[#A855F7]">
            {uploading ? 'Upload in progress...' : 'Upload From Files'}
          </Text>
        </Pressable>
      </View>

      {/* Pair Windows Laptop */}
      <View className="gap-3 rounded-3xl border border-white/10 bg-[#131625] p-4">
        <Text className="text-sm font-bold text-[#F8FAFC]">
          Stream From Windows Laptop (LAN)
        </Text>
        <Text className="text-xs text-[#94A3B8]">
          Enter the pairing code or paste QR payload from your laptop’s Media Host (port 4747).
        </Text>
        <TextInput
          value={pairingCode}
          onChangeText={setPairingCode}
          placeholder="Pairing code (e.g. FF-123456) or QR JSON"
          placeholderTextColor="#64748B"
          className="rounded-xl border border-white/10 bg-[#1C2033] px-3.5 py-2.5 text-xs text-[#F8FAFC]"
        />
        <TextInput
          value={manualIp}
          onChangeText={setManualIp}
          placeholder="Optional manual laptop IP (e.g. 192.168.1.25)"
          placeholderTextColor="#64748B"
          className="rounded-xl border border-white/10 bg-[#1C2033] px-3.5 py-2.5 text-xs text-[#F8FAFC]"
        />
        <Pressable
          onPress={() => void handlePairLaptop()}
          className="items-center rounded-xl bg-[#EC4899] py-3"
        >
          <Text className="text-xs font-semibold text-white">Pair Laptop Host</Text>
        </Pressable>

        {hosts.map((h) => (
          <View key={h.id} className="rounded-xl bg-[#1C2033] p-3">
            <Text className="text-xs font-semibold text-[#F8FAFC]">
              {h.hostName} ({h.isOnline ? 'Online' : 'Offline'})
            </Text>
            <Text className="text-[11px] text-[#94A3B8]">
              {h.localIp}:{h.port} · {h.sharedFolders.length} shared folder(s)
            </Text>
          </View>
        ))}
      </View>

      {user && (
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search your videos..."
          placeholderTextColor="#64748B"
          className="rounded-xl border border-white/10 bg-[#131625] px-4 py-2.5 text-xs text-[#F8FAFC]"
        />
      )}
    </View>
  );

  return (
    <SafeAreaView className="flex-1 bg-[#0B0D17]">
      <FlatList
        data={user ? items : []}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={headerContent}
        contentContainerClassName="px-4 py-5 pb-10"
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        windowSize={7}
        removeClippedSubviews
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push({ pathname: '/watch/[id]', params: { id: item.id } })}
            className="mb-3 rounded-2xl border border-white/10 bg-[#1C2033] p-4"
          >
            <Text className="text-sm font-bold text-[#F8FAFC]">{item.title}</Text>
            <Text className="mt-1 text-xs text-[#94A3B8]">
              {item.sources[0]?.sourceType === 'LOCAL_HOST' ? 'Laptop LAN' : 'Uploaded'} ·{' '}
              {item.durationSec > 0 ? formatDuration(item.durationSec) : 'Video'} · Tap to Watch
            </Text>
          </Pressable>
        )}
        ListEmptyComponent={
          !user ? (
            <Pressable
              onPress={() => router.push('/(auth)/login')}
              className="items-center rounded-xl bg-[#1C2033] py-3.5"
            >
              <Text className="text-xs font-semibold text-[#A855F7]">
                Sign In to Sync Your Library
              </Text>
            </Pressable>
          ) : loading ? (
            <ActivityIndicator color="#8B5CF6" />
          ) : (
            <View className="rounded-2xl border border-white/10 bg-[#131625] p-5">
              <Text className="text-xs text-[#94A3B8]">
                No videos indexed yet. Upload a video or scan folders on your Windows Media Host.
              </Text>
            </View>
          )
        }
      />
    </SafeAreaView>
  );
}
