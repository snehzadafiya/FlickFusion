import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { FlickFusionApiClient, type TokenStorageAdapter } from '@flickfusion/api-client';

const ACCESS_KEY = 'flickfusion.access_token';
const REFRESH_KEY = 'flickfusion.refresh_token';

const memoryFallback = new Map<string, string>();

async function secureGet(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return memoryFallback.get(key) ?? null;
  }
  return SecureStore.getItemAsync(key);
}

async function secureSet(key: string, value: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (value === null) memoryFallback.delete(key);
    else memoryFallback.set(key, value);
    return;
  }
  if (value === null) {
    await SecureStore.deleteItemAsync(key);
  } else {
    await SecureStore.setItemAsync(key, value);
  }
}

export const mobileTokenStorage: TokenStorageAdapter = {
  getAccessToken: () => secureGet(ACCESS_KEY),
  setAccessToken: (token) => secureSet(ACCESS_KEY, token),
  getRefreshToken: () => secureGet(REFRESH_KEY),
  setRefreshToken: (token) => secureSet(REFRESH_KEY, token),
  clear: async () => {
    await Promise.all([secureSet(ACCESS_KEY, null), secureSet(REFRESH_KEY, null)]);
  },
};

export const MOBILE_API_URL =
  process.env.EXPO_PUBLIC_API_URL?.trim() || 'http://localhost:4000/api';

let onExpired: (() => void) | null = null;
export function registerMobileSessionExpired(cb: () => void) {
  onExpired = cb;
}

export const mobileApiClient = new FlickFusionApiClient({
  baseUrl: MOBILE_API_URL,
  tokenStorage: mobileTokenStorage,
  useCookies: false,
  onSessionExpired: () => onExpired?.(),
});

export function resolveMobileAssetUrl(assetUrl: string | null | undefined): string | null {
  if (!assetUrl) return null;
  if (
    assetUrl.startsWith('http://') ||
    assetUrl.startsWith('https://') ||
    assetUrl.startsWith('file://') ||
    assetUrl.startsWith('content://')
  ) {
    return assetUrl;
  }
  if (assetUrl.startsWith('/api/')) {
    const origin = MOBILE_API_URL.replace(/\/api\/?$/, '');
    return `${origin}${assetUrl}`;
  }
  return assetUrl;
}
