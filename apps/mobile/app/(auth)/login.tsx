import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Link, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlickFusionApiError } from '@flickfusion/api-client';
import { loginSchema } from '@flickfusion/validation';
import { FlickFusionLogo } from '../../src/components/FlickFusionLogo';
import { mobileApiClient } from '../../src/lib/api';
import { useMobileAuthStore } from '../../src/store/authStore';

export default function MobileLoginScreen() {
  const router = useRouter();
  const setAuthUser = useMobileAuthStore((s) => s.setAuthUser);

  const [emailOrUsername, setEmailOrUsername] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async () => {
    setErrorMsg(null);
    const platform =
      Platform.OS === 'android' ? 'ANDROID' : Platform.OS === 'ios' ? 'IOS' : 'WEB';
    const parsed = loginSchema.safeParse({
      emailOrUsername,
      password,
      platform,
      deviceName: `FlickFusion ${Platform.OS}`,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Enter valid credentials');
      return;
    }

    setSubmitting(true);
    try {
      const session = await mobileApiClient.auth.login(parsed.data);
      setAuthUser(session.user, session.sessionId);
      router.replace('/(tabs)');
    } catch (err) {
      setErrorMsg(err instanceof FlickFusionApiError ? err.message : 'Unable to reach server');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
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
          contentContainerClassName="flex-grow justify-center px-6 py-8"
        >
          <View className="mb-8 flex-row items-center justify-between">
            <FlickFusionLogo size={38} showWordmark showTagline />
            <Link href="/onboarding" asChild>
              <Pressable
                hitSlop={10}
                className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5"
                style={{
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: 'rgba(255, 255, 255, 0.18)',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                }}
              >
                <Text
                  className="text-xs font-semibold text-[#E2E8F0]"
                  style={{ color: '#E2E8F0', fontSize: 12, fontWeight: '600' }}
                >
                  Tour
                </Text>
              </Pressable>
            </Link>
          </View>

          <View className="rounded-3xl border border-white/10 bg-[#131625] p-6">
            <Text className="text-2xl font-bold text-[#F8FAFC]">Welcome back</Text>
            <Text className="mt-1 text-sm text-[#94A3B8]">
              Sign in to sync your libraries and join watch parties.
            </Text>

            {errorMsg && (
              <View className="mt-4 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-3">
                <Text className="text-xs text-[#FCA5A5]">{errorMsg}</Text>
              </View>
            )}

            <View className="mt-5 gap-4">
              <View>
                <Text className="mb-1.5 text-xs font-medium text-[#94A3B8]">
                  Email or Username
                </Text>
                <TextInput
                  value={emailOrUsername}
                  onChangeText={setEmailOrUsername}
                  autoCapitalize="none"
                  placeholder="demo_host"
                  placeholderTextColor="#64748B"
                  className="rounded-xl border border-white/10 bg-[#1C2033] px-4 py-3 text-sm text-[#F8FAFC]"
                />
              </View>

              <View>
                <View className="mb-1.5 flex-row items-center justify-between">
                  <Text
                    className="text-xs font-medium text-[#94A3B8]"
                    style={{ color: '#94A3B8', fontSize: 12, fontWeight: '500' }}
                  >
                    Password
                  </Text>
                  <Link href="/(auth)/forgot-password" asChild>
                    <Pressable hitSlop={10} className="px-1 py-0.5">
                      <Text
                        className="text-xs font-semibold text-[#D8B4FE]"
                        style={{ color: '#D8B4FE', fontSize: 13, fontWeight: '600' }}
                      >
                        Forgot?
                      </Text>
                    </Pressable>
                  </Link>
                </View>
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  placeholder="••••••••"
                  placeholderTextColor="#64748B"
                  className="rounded-xl border border-white/10 bg-[#1C2033] px-4 py-3 text-sm text-[#F8FAFC]"
                />
              </View>

              <Pressable
                onPress={() => void handleLogin()}
                disabled={submitting}
                className="items-center rounded-xl bg-[#8B5CF6] py-3.5"
              >
                <Text className="text-sm font-semibold text-white">
                  {submitting ? 'Signing in...' : 'Sign In'}
                </Text>
              </Pressable>

              <View
                className="mt-1 flex-row items-center justify-center gap-2 pt-3"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  paddingTop: 12,
                }}
              >
                <Text
                  className="text-sm text-[#CBD5E1]"
                  style={{ color: '#CBD5E1', fontSize: 14 }}
                >
                  Need an account?
                </Text>
                <Link href="/(auth)/register" asChild>
                  <Pressable
                    hitSlop={12}
                    className="rounded-lg bg-[#A855F7]/20 px-2.5 py-1"
                    style={{
                      backgroundColor: 'rgba(168, 85, 247, 0.22)',
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 8,
                    }}
                  >
                    <Text
                      className="text-sm font-bold text-[#D8B4FE]"
                      style={{ color: '#D8B4FE', fontSize: 14, fontWeight: '700' }}
                    >
                      Sign up
                    </Text>
                  </Pressable>
                </Link>
              </View>
            </View>
          </View>

          <Pressable onPress={() => router.replace('/(tabs)')} className="mt-6 items-center">
            <Text className="text-xs font-medium text-[#94A3B8]">Continue as Guest Preview</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
