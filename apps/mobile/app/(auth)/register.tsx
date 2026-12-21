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
import { registerSchema } from '@flickfusion/validation';
import { FlickFusionLogo } from '../../src/components/FlickFusionLogo';
import { mobileApiClient } from '../../src/lib/api';
import { useMobileAuthStore } from '../../src/store/authStore';

export default function MobileRegisterScreen() {
  const router = useRouter();
  const setAuthUser = useMobileAuthStore((s) => s.setAuthUser);

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleRegister = async () => {
    setErrorMsg(null);
    const platform =
      Platform.OS === 'android' ? 'ANDROID' : Platform.OS === 'ios' ? 'IOS' : 'WEB';
    const parsed = registerSchema.safeParse({
      displayName,
      username,
      email,
      password,
      platform,
      deviceName: `FlickFusion ${Platform.OS}`,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Invalid registration details');
      return;
    }

    setSubmitting(true);
    try {
      const session = await mobileApiClient.auth.register(parsed.data);
      setAuthUser(session.user, session.sessionId);
      router.replace({
        pathname: '/(auth)/verify-email',
        params: session.devEmailVerificationToken
          ? { token: session.devEmailVerificationToken }
          : {},
      });
    } catch (err) {
      setErrorMsg(err instanceof FlickFusionApiError ? err.message : 'Registration failed');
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
          <View className="mb-6">
            <FlickFusionLogo size={36} showWordmark />
          </View>

          <View className="rounded-3xl border border-white/10 bg-[#131625] p-6">
            <Text className="text-2xl font-bold text-[#F8FAFC]">Create Account</Text>
            <Text className="mt-1 text-sm text-[#94A3B8]">
              Join FlickFusion on mobile and laptop.
            </Text>

            {errorMsg && (
              <View className="mt-4 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-3">
                <Text className="text-xs text-[#FCA5A5]">{errorMsg}</Text>
              </View>
            )}

            <View className="mt-5 gap-3.5">
              <TextInput
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="Display Name"
                placeholderTextColor="#64748B"
                className="rounded-xl border border-white/10 bg-[#1C2033] px-4 py-3 text-sm text-[#F8FAFC]"
              />
              <TextInput
                value={username}
                onChangeText={setUsername}
                autoCapitalize="none"
                placeholder="Username (e.g. alex_cinema)"
                placeholderTextColor="#64748B"
                className="rounded-xl border border-white/10 bg-[#1C2033] px-4 py-3 text-sm text-[#F8FAFC]"
              />
              <TextInput
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder="Email address"
                placeholderTextColor="#64748B"
                className="rounded-xl border border-white/10 bg-[#1C2033] px-4 py-3 text-sm text-[#F8FAFC]"
              />
              <TextInput
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                placeholder="Password (min 8 chars, upper, lower & number)"
                placeholderTextColor="#64748B"
                className="rounded-xl border border-white/10 bg-[#1C2033] px-4 py-3 text-sm text-[#F8FAFC]"
              />

              <Pressable
                onPress={() => void handleRegister()}
                disabled={submitting}
                className="mt-1 items-center rounded-xl bg-[#8B5CF6] py-3.5"
              >
                <Text className="text-sm font-semibold text-white">
                  {submitting ? 'Creating account...' : 'Create Account'}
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
                  Already registered?
                </Text>
                <Link href="/(auth)/login" asChild>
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
                      Sign in
                    </Text>
                  </Pressable>
                </Link>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
