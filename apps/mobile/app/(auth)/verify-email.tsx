import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlickFusionApiError } from '@flickfusion/api-client';
import { verifyEmailSchema } from '@flickfusion/validation';
import { mobileApiClient } from '../../src/lib/api';
import { useMobileAuthStore } from '../../src/store/authStore';

export default function MobileVerifyEmailScreen() {
  const params = useLocalSearchParams<{ token?: string }>();
  const router = useRouter();
  const setAuthUser = useMobileAuthStore((s) => s.setAuthUser);

  const [token, setToken] = useState(params.token ?? '');
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleVerify = async () => {
    setMessage(null);
    const parsed = verifyEmailSchema.safeParse({ token });
    if (!parsed.success) {
      setMessage(parsed.error.issues[0]?.message ?? 'Invalid verification token');
      return;
    }

    setSubmitting(true);
    try {
      const res = await mobileApiClient.auth.verifyEmail(parsed.data);
      setAuthUser(res.user);
      router.replace('/(tabs)');
    } catch (err) {
      setMessage(err instanceof FlickFusionApiError ? err.message : 'Verification failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      className="flex-1 justify-center bg-[#0B0D17] px-6"
      style={{
        flex: 1,
        backgroundColor: '#0B0D17',
        justifyContent: 'center',
        paddingHorizontal: 24,
      }}
    >
      <View className="rounded-3xl border border-white/15 bg-[#131625] p-6">
        <Text className="text-xl font-bold text-[#F8FAFC]">Verify Your Email</Text>
        <Text className="mt-1 text-sm text-[#CBD5E1]">
          Enter your verification token if available, or skip for now to start streaming.
        </Text>

        {message && (
          <View className="mt-3 rounded-xl bg-[#EF4444]/15 p-3">
            <Text className="text-xs text-[#FCA5A5]">{message}</Text>
          </View>
        )}

        <TextInput
          value={token}
          onChangeText={setToken}
          placeholder="Verification token"
          placeholderTextColor="#94A3B8"
          className="mt-4 rounded-xl border border-white/15 bg-[#1C2033] px-4 py-3 text-xs text-[#F8FAFC]"
        />

        <Pressable
          onPress={() => void handleVerify()}
          disabled={submitting}
          className="mt-4 items-center rounded-xl bg-[#8B5CF6] py-3.5"
        >
          <Text className="text-sm font-semibold text-white">
            {submitting ? 'Verifying...' : 'Verify Email'}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => router.replace('/(tabs)')}
          className="mt-3 items-center rounded-xl border border-white/15 bg-[#1C2033] py-3"
        >
          <Text className="text-sm font-semibold text-[#D8B4FE]">
            Skip for now · Continue to FlickFusion
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
