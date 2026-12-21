import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const booleanFlag = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .optional()
  .transform((v) => (v === undefined ? undefined : v === true || v === 'true'));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().optional(),
  API_PORT: z.coerce.number().int().positive().optional(),
  API_HOST: z.string().default('0.0.0.0'),
  API_BASE_URL: z.string().url().default('http://localhost:4000'),
  WEB_APP_URL: z.string().url().default('http://localhost:5173'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:8081'),
  CROSS_SITE_COOKIES: booleanFlag,
  MEDIA_PROCESS_INLINE: booleanFlag.transform((v) => Boolean(v)),
  AI_REMOTE_STREAM_FETCH: booleanFlag.transform((v) => Boolean(v)),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://flickfusion:flickfusion_dev_password@localhost:5432/flickfusion'),
  REDIS_URL: z.string().optional().default(''),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default('dev_only_access_secret_replace_before_production_32chars'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default('dev_only_refresh_secret_replace_before_production_32chars'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(30),
  MEDIA_TOKEN_SECRET: z
    .string()
    .min(16)
    .default('dev_only_media_secret_replace_before_production_32chars'),
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  AI_SERVICE_URL: z.string().optional().default(''),
  OPENAI_API_KEY: z.string().optional().default(''),
  GEMINI_API_KEY: z.string().optional().default(''),
  WHISPER_MODEL_SIZE: z.string().default('base'),
  WHISPER_DEVICE: z.string().default('cpu'),
  STUN_SERVER_URL: z.string().default('stun:stun.l.google.com:19302'),
  TURN_SERVER_URL: z.string().optional().default(''),
  TURN_USERNAME: z.string().optional().default(''),
  TURN_CREDENTIAL: z.string().optional().default(''),
  EXPO_PROJECT_ID: z.string().optional().default(''),
  REMOTE_RELAY_ENABLED: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === undefined || v === true || v === 'true'),
  AVATAR_STORAGE_PATH: z.string().default('./storage/avatars'),
  MEDIA_STORAGE_PATH: z.string().default('./storage/media'),
  THUMBNAIL_STORAGE_PATH: z.string().default('./storage/thumbnails'),
  HLS_STORAGE_PATH: z.string().default('./storage/hls'),
  SUBTITLE_STORAGE_PATH: z.string().default('./storage/subtitles'),
  FFMPEG_PATH: z.string().default('ffmpeg'),
  FFPROBE_PATH: z.string().default('ffprobe'),
});

const parsed = envSchema.parse(process.env);

if (parsed.NODE_ENV === 'production') {
  if (
    parsed.JWT_ACCESS_SECRET.startsWith('dev_only_') ||
    parsed.JWT_REFRESH_SECRET.startsWith('dev_only_') ||
    parsed.JWT_ACCESS_SECRET.length < 32 ||
    parsed.JWT_REFRESH_SECRET.length < 32
  ) {
    throw new Error(
      'Production environment requires strong JWT_ACCESS_SECRET and JWT_REFRESH_SECRET (>= 32 chars).',
    );
  }
}

function normalizeUrlOrigin(rawUrl: string): string {
  const cleaned = rawUrl.trim().replace(/\/+$/, '');
  try {
    return new URL(cleaned).origin;
  } catch {
    return cleaned;
  }
}

const normalizedApiBaseUrl = parsed.API_BASE_URL.trim().replace(/\/+$/, '');
const normalizedWebAppUrl = parsed.WEB_APP_URL.trim().replace(/\/+$/, '');
const apiOrigin = normalizeUrlOrigin(normalizedApiBaseUrl);
const webOrigin = normalizeUrlOrigin(normalizedWebAppUrl);
const corsOrigins = Array.from(
  new Set(
    parsed.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean)
      .concat(webOrigin),
  ),
);
const isHttpsSplitOrigin =
  normalizedApiBaseUrl.startsWith('https://') &&
  normalizedWebAppUrl.startsWith('https://') &&
  apiOrigin !== webOrigin;

export const env = {
  ...parsed,
  API_PORT: parsed.PORT ?? parsed.API_PORT ?? 4000,
  API_BASE_URL: normalizedApiBaseUrl,
  WEB_APP_URL: normalizedWebAppUrl,
  AI_SERVICE_URL: parsed.AI_SERVICE_URL.trim().replace(/\/+$/, ''),
  corsOrigins,
  useCrossSiteCookies: parsed.CROSS_SITE_COOKIES ?? isHttpsSplitOrigin,
  isAllowedOrigin(origin: string | undefined): boolean {
    if (!origin) return true;
    const normalized = origin.trim().replace(/\/+$/, '');
    return corsOrigins.includes(normalized) || normalized === webOrigin;
  },
  avatarStorageAbsPath: path.resolve(process.cwd(), parsed.AVATAR_STORAGE_PATH),
  mediaStorageAbsPath: path.resolve(process.cwd(), parsed.MEDIA_STORAGE_PATH),
  thumbnailStorageAbsPath: path.resolve(process.cwd(), parsed.THUMBNAIL_STORAGE_PATH),
  hlsStorageAbsPath: path.resolve(process.cwd(), parsed.HLS_STORAGE_PATH),
  subtitleStorageAbsPath: path.resolve(process.cwd(), parsed.SUBTITLE_STORAGE_PATH),
  isProduction: parsed.NODE_ENV === 'production',
  isTest: parsed.NODE_ENV === 'test',
  isGoogleOAuthConfigured: Boolean(parsed.GOOGLE_CLIENT_ID),
  isRedisConfigured: Boolean(parsed.REDIS_URL),
  isAiConfigured: Boolean(parsed.AI_SERVICE_URL.trim()),
  isLlmConfigured: Boolean(parsed.GEMINI_API_KEY || parsed.OPENAI_API_KEY),
  isTurnConfigured: Boolean(parsed.TURN_SERVER_URL),
  isExpoPushConfigured: Boolean(parsed.EXPO_PROJECT_ID),
};
