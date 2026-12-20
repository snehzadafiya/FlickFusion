import { useEffect, useRef } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { FlickFusionLogo } from './FlickFusionLogo';

export function SplashScreen({ onFinish }: { onFinish: () => void }) {
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.9)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, friction: 6, useNativeDriver: true }),
    ]).start();

    const timer = setTimeout(onFinish, 1400);
    return () => clearTimeout(timer);
  }, [onFinish, opacity, scale]);

  return (
    <View className="flex-1 items-center justify-center bg-[#0B0D17] px-6">
      <Animated.View
        style={{ opacity, transform: [{ scale }] }}
        className="items-center gap-4"
      >
        <FlickFusionLogo size={84} showWordmark={false} />
        <View className="items-center">
          <Text className="text-3xl font-bold text-[#F8FAFC]">
            Flick<Text className="text-[#EC4899]">Fusion</Text>
          </Text>
          <Text className="mt-1 text-sm text-[#94A3B8]">Watch Together. Stay Connected.</Text>
        </View>
      </Animated.View>

      <Pressable onPress={onFinish} className="mt-10 rounded-xl bg-[#1C2033] px-4 py-2">
        <Text className="text-xs font-medium text-[#94A3B8]">Skip</Text>
      </Pressable>
    </View>
  );
}
