import { afterEach, describe, expect, it, vi } from 'vitest';

const ENV_KEYS = [
  'NODE_ENV',
  'PORT',
  'API_PORT',
  'API_BASE_URL',
  'WEB_APP_URL',
  'CORS_ORIGINS',
  'CROSS_SITE_COOKIES',
  'MEDIA_PROCESS_INLINE',
  'AI_REMOTE_STREAM_FETCH',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'MEDIA_TOKEN_SECRET',
] as const;

const originalSnapshot: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

afterEach(() => {
  for (const key of ENV_KEYS) {
    const original = originalSnapshot[key];
    if (original === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = original;
    }
  }
  vi.resetModules();
});

async function loadFreshEnv(overrides: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>) {
  vi.resetModules();
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  const mod = await import('../config/env.js');
  return mod.env;
}

describe('cloud & Managed PaaS env configuration', () => {
  it('prefers PaaS-injected PORT over default API_PORT and normalizes CORS trailing slashes', async () => {
    const loaded = await loadFreshEnv({
      NODE_ENV: 'production',
      PORT: '8080',
      API_PORT: '4000',
      API_BASE_URL: 'https://flickfusion-api.up.railway.app/',
      WEB_APP_URL: 'https://flickfusion-web.vercel.app/',
      CORS_ORIGINS: 'https://flickfusion-web.vercel.app/, https://preview.pages.dev/',
      CROSS_SITE_COOKIES: undefined,
      MEDIA_PROCESS_INLINE: 'true',
      AI_REMOTE_STREAM_FETCH: 'true',
      JWT_ACCESS_SECRET: 'a'.repeat(36),
      JWT_REFRESH_SECRET: 'b'.repeat(36),
      MEDIA_TOKEN_SECRET: 'c'.repeat(36),
    });

    expect(loaded.API_PORT).toBe(8080);
    expect(loaded.API_BASE_URL).toBe('https://flickfusion-api.up.railway.app');
    expect(loaded.WEB_APP_URL).toBe('https://flickfusion-web.vercel.app');
    expect(loaded.useCrossSiteCookies).toBe(true);
    expect(loaded.MEDIA_PROCESS_INLINE).toBe(true);
    expect(loaded.AI_REMOTE_STREAM_FETCH).toBe(true);
    expect(loaded.isAllowedOrigin('https://flickfusion-web.vercel.app')).toBe(true);
    expect(loaded.isAllowedOrigin('https://preview.pages.dev/')).toBe(true);
    expect(loaded.isAllowedOrigin('https://evil.example.com')).toBe(false);
  });

  it('keeps SameSite=Lax on same-origin HTTPS unless CROSS_SITE_COOKIES=true', async () => {
    const sameOriginEnv = await loadFreshEnv({
      NODE_ENV: 'production',
      PORT: undefined,
      API_PORT: '4000',
      API_BASE_URL: 'https://watch.example.com',
      WEB_APP_URL: 'https://watch.example.com',
      CROSS_SITE_COOKIES: undefined,
      JWT_ACCESS_SECRET: 'a'.repeat(36),
      JWT_REFRESH_SECRET: 'b'.repeat(36),
      MEDIA_TOKEN_SECRET: 'c'.repeat(36),
    });

    expect(sameOriginEnv.API_PORT).toBe(4000);
    expect(sameOriginEnv.useCrossSiteCookies).toBe(false);
  });
});
