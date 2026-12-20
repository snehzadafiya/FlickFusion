import '../global.css';
import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MobileRealtimeOverlay } from '../src/components/MobileRealtimeOverlay';
import { SplashScreen } from '../src/components/SplashScreen';
import { useMobileAuthStore } from '../src/store/authStore';

const queryClient = new QueryClient();

export default function RootLayout() {
  const bootstrap = useMobileAuthStore((s) => s.bootstrap);
  const [showSplash, setShowSplash] = useState(true);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="light" />
        {showSplash ? (
          <SplashScreen onFinish={() => setShowSplash(false)} />
        ) : (
          <>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: '#0B0D17' },
              }}
            />
            <MobileRealtimeOverlay />
          </>
        )}
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
