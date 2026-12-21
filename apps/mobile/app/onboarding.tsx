import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlickFusionLogo } from '../src/components/FlickFusionLogo';

const SLIDES = [
  {
    badge: 'Cross-Device Streaming',
    title: 'Watch From Your Laptop on Your Phone',
    description:
      'Pair over local Wi-Fi using QR or pairing codes to stream your personal media library directly without cloud uploads.',
  },
  {
    badge: 'Watch Parties',
    title: 'Synced Playback & Voice Channels',
    description:
      'Join private or public screening rooms with real-time chat, reactions, and synchronized playback drift control.',
  },
  {
    badge: 'AI Cinema Tools',
    title: 'Subtitles, Translation & Spoiler Guard',
    description:
      'Generate SRT/WebVTT captions with Faster-Whisper and explore scene explanations clamped safely to your current timestamp.',
  },
] as const;

export default function OnboardingScreen() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const slide = SLIDES[step];

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      className="flex-1 justify-between bg-[#0B0D17] px-6 py-8"
      style={{
        flex: 1,
        backgroundColor: '#0B0D17',
        justifyContent: 'space-between',
        paddingHorizontal: 24,
        paddingVertical: 32,
      }}
    >
      <View className="flex-row items-center justify-between">
        <FlickFusionLogo size={36} showWordmark />
        <Pressable onPress={() => router.replace('/(auth)/login')}>
          <Text className="text-xs font-semibold text-[#94A3B8]">Skip</Text>
        </Pressable>
      </View>

      <View className="rounded-3xl border border-white/10 bg-[#131625] p-6">
        <View className="self-start rounded-full bg-[#8B5CF6]/20 px-3 py-1">
          <Text className="text-xs font-semibold text-[#A855F7]">{slide.badge}</Text>
        </View>
        <Text className="mt-5 text-2xl font-bold text-[#F8FAFC]">{slide.title}</Text>
        <Text className="mt-3 text-sm leading-6 text-[#94A3B8]">{slide.description}</Text>
      </View>

      <View className="gap-4">
        <View className="flex-row justify-center gap-2">
          {SLIDES.map((s, idx) => (
            <View
              key={s.badge}
              className={`h-2 rounded-full ${
                idx === step ? 'w-7 bg-[#8B5CF6]' : 'w-2 bg-[#1C2033]'
              }`}
            />
          ))}
        </View>

        {step < SLIDES.length - 1 ? (
          <Pressable
            onPress={() => setStep((prev) => prev + 1)}
            className="items-center rounded-2xl bg-[#8B5CF6] py-3.5"
          >
            <Text className="text-sm font-semibold text-white">Next</Text>
          </Pressable>
        ) : (
          <View className="gap-2.5">
            <Pressable
              onPress={() => router.replace('/(auth)/register')}
              className="items-center rounded-2xl bg-[#8B5CF6] py-3.5"
            >
              <Text className="text-sm font-semibold text-white">Create Account</Text>
            </Pressable>
            <Pressable
              onPress={() => router.replace('/(auth)/login')}
              className="items-center rounded-2xl border border-white/10 bg-[#1C2033] py-3.5"
            >
              <Text className="text-sm font-semibold text-[#F8FAFC]">Sign In</Text>
            </Pressable>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}
