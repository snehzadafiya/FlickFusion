import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlickFusionApiError } from '@flickfusion/api-client';
import { forgotPasswordSchema, resetPasswordSchema } from '@flickfusion/validation';
import { mobileApiClient } from '../../src/lib/api';

export default function MobileForgotPasswordScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [step, setStep] = useState<'request' | 'confirm'>('request');
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleRequest = async () => {
    setFeedback(null);
    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setFeedback(parsed.error.issues[0]?.message ?? 'Enter a valid email');
      return;
    }
    try {
      const res = await mobileApiClient.auth.forgotPassword(parsed.data);
      if (res.devPasswordResetToken) {
        setResetToken(res.devPasswordResetToken);
      }
      setStep('confirm');
      setFeedback('Enter the reset token and your new password.');
    } catch (err) {
      setFeedback(err instanceof FlickFusionApiError ? err.message : 'Request failed');
    }
  };

  const handleReset = async () => {
    setFeedback(null);
    const parsed = resetPasswordSchema.safeParse({ token: resetToken, newPassword });
    if (!parsed.success) {
      setFeedback(parsed.error.issues[0]?.message ?? 'Invalid reset fields');
      return;
    }
    try {
      await mobileApiClient.auth.resetPassword(parsed.data);
      router.replace('/(auth)/login');
    } catch (err) {
      setFeedback(err instanceof FlickFusionApiError ? err.message : 'Reset failed');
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
      <View className="rounded-3xl border border-white/10 bg-[#131625] p-6">
        <Text className="text-xl font-bold text-[#F8FAFC]">Reset Password</Text>
        {feedback && <Text className="mt-2 text-xs text-[#A855F7]">{feedback}</Text>}

        {step === 'request' ? (
          <View className="mt-4 gap-3">
            <TextInput
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="Account email"
              placeholderTextColor="#64748B"
              className="rounded-xl border border-white/10 bg-[#1C2033] px-4 py-3 text-sm text-[#F8FAFC]"
            />
            <Pressable
              onPress={() => void handleRequest()}
              className="items-center rounded-xl bg-[#8B5CF6] py-3.5"
            >
              <Text className="text-sm font-semibold text-white">Send Reset Token</Text>
            </Pressable>
          </View>
        ) : (
          <View className="mt-4 gap-3">
            <TextInput
              value={resetToken}
              onChangeText={setResetToken}
              placeholder="Reset token"
              placeholderTextColor="#64748B"
              className="rounded-xl border border-white/10 bg-[#1C2033] px-4 py-3 text-xs text-[#F8FAFC]"
            />
            <TextInput
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry
              placeholder="New password"
              placeholderTextColor="#64748B"
              className="rounded-xl border border-white/10 bg-[#1C2033] px-4 py-3 text-sm text-[#F8FAFC]"
            />
            <Pressable
              onPress={() => void handleReset()}
              className="items-center rounded-xl bg-[#8B5CF6] py-3.5"
            >
              <Text className="text-sm font-semibold text-white">Update Password</Text>
            </Pressable>
          </View>
        )}

        <Pressable onPress={() => router.back()} className="mt-4 items-center">
          <Text className="text-xs text-[#94A3B8]">Back to Sign In</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
