/**
 * FlickFusion Brand & Design System Tokens
 * Tagline: Watch Together. Stay Connected.
 */

export const FLICKFUSION_BRAND = {
  name: 'FlickFusion',
  tagline: 'Watch Together. Stay Connected.',
} as const;

export const FLICKFUSION_COLORS = {
  bgMain: '#0B0D17',
  bgSecondary: '#131625',
  bgCard: '#1C2033',
  bgElevated: '#232842',
  primaryPurple: '#8B5CF6',
  secondaryPurple: '#A855F7',
  accentPink: '#EC4899',
  textPrimary: '#F8FAFC',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  borderSubtle: 'rgba(148, 163, 184, 0.14)',
  borderActive: 'rgba(139, 92, 246, 0.45)',
  success: '#22C55E',
  warning: '#F59E0B',
  error: '#EF4444',
} as const;

export const FLICKFUSION_TYPOGRAPHY = {
  displayFont: 'Poppins',
  bodyFont: 'Inter',
} as const;

export const FLICKFUSION_LIMITS = {
  defaultPageSize: 20,
  maxPageSize: 100,
  maxBioLength: 300,
  maxAvatarBytes: 5 * 1024 * 1024, // 5 MB
  maxMediaUploadBytes: 2 * 1024 * 1024 * 1024, // 2 GB
  maxSubtitleBytes: 5 * 1024 * 1024, // 5 MB
  allowedAvatarMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] as const,
  allowedVideoExtensions: ['.mp4', '.mkv', '.avi', '.mov', '.webm'] as const,
  allowedSubtitleExtensions: ['.srt', '.vtt'] as const,
  accessTokenMinutes: 15,
  refreshTokenDays: 30,
  mediaStreamTokenMinutes: 30,
} as const;

export { formatDuration } from './format.js';
export { convertSrtToVtt, parseSubtitleCues, type SubtitleCue } from './subtitles.js';
export {
  EventDeduplicator,
  computeDriftCorrection,
  measureBestClockOffsetMs,
  projectPlaybackPosition,
  type DriftCorrectionDecision,
  type SyncPlaybackProjectionInput,
} from './sync.js';
