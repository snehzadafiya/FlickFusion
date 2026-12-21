import { FlickFusionApiClient, type TokenStorageAdapter } from '@flickfusion/api-client';

let inMemoryAccessToken: string | null = null;

const webTokenStorage: TokenStorageAdapter = {
  getAccessToken: () => inMemoryAccessToken,
  setAccessToken: (token) => {
    inMemoryAccessToken = token;
  },
  // Web refresh tokens live in HttpOnly cookies set by the API; never stored in localStorage.
  getRefreshToken: () => null,
  setRefreshToken: () => undefined,
  clear: () => {
    inMemoryAccessToken = null;
  },
};

export const API_BASE_URL = (
  import.meta.env.VITE_API_URL?.trim() || '/api'
).replace(/\/+$/, '');

let sessionExpiredCallback: (() => void) | null = null;

export function registerSessionExpiredHandler(handler: () => void) {
  sessionExpiredCallback = handler;
}

export const apiClient = new FlickFusionApiClient({
  baseUrl: API_BASE_URL,
  tokenStorage: webTokenStorage,
  useCookies: true,
  onSessionExpired: () => {
    sessionExpiredCallback?.();
  },
});

export function resolveAvatarUrl(avatarUrl: string | null | undefined): string | null {
  return resolveMediaAssetUrl(avatarUrl);
}

export function resolveMediaAssetUrl(assetUrl: string | null | undefined): string | null {
  if (!assetUrl) return null;
  if (
    assetUrl.startsWith('http://') ||
    assetUrl.startsWith('https://') ||
    assetUrl.startsWith('blob:')
  ) {
    return assetUrl;
  }
  if (assetUrl.startsWith('/api/')) {
    const base = API_BASE_URL.endsWith('/api') ? API_BASE_URL.slice(0, -4) : '';
    return `${base}${assetUrl}`;
  }
  return assetUrl;
}
