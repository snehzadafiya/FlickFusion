import { describe, expect, it } from 'vitest';
import {
  FLICKFUSION_BRAND,
  FLICKFUSION_COLORS,
  convertSrtToVtt,
  formatDuration,
  parseSubtitleCues,
} from '@flickfusion/config';
import { normalizeMobileVideoAsset } from '../lib/videoAsset';
import { SOCKET_EVENTS } from '@flickfusion/shared-types';
import {
  aiAssistantQuerySchema,
  createWatchRoomSchema,
  generateSubtitlesSchema,
  loginSchema,
  pairMediaHostSchema,
  registerPushTokenSchema,
  registerSchema,
  semanticSearchQuerySchema,
  startCallSchema,
  streamAccessQuerySchema,
  translateSubtitlesSchema,
  updateWatchProgressSchema,
} from '@flickfusion/validation';

describe('FlickFusion Mobile Smoke Checks (Phases 1–2)', () => {
  it('loads shared FlickFusion brand and color tokens', () => {
    expect(FLICKFUSION_BRAND.name).toBe('FlickFusion');
    expect(FLICKFUSION_COLORS.bgMain).toBe('#0B0D17');
    expect(FLICKFUSION_COLORS.primaryPurple).toBe('#8B5CF6');
  });

  it('validates mobile auth, pairing, and watch progress schemas', () => {
    const login = loginSchema.parse({
      emailOrUsername: 'demo_host',
      password: 'Password123',
      platform: 'ANDROID',
    });
    expect(login.platform).toBe('ANDROID');

    const reg = registerSchema.safeParse({
      email: 'mobile@flickfusion.dev',
      username: 'mobile_user',
      displayName: 'Mobile User',
      password: 'Password123',
      platform: 'IOS',
    });
    expect(reg.success).toBe(true);

    expect(
      pairMediaHostSchema.parse({
        pairingCode: 'FF-654321',
        hostIp: '192.168.1.20',
        hostPort: 4747,
      }).pairingCode,
    ).toBe('FF-654321');

    expect(updateWatchProgressSchema.parse({ positionSec: 45, durationSec: 300 }).positionSec).toBe(
      45,
    );
  });

  it('converts SRT subtitles to WebVTT and parses timed cues for mobile overlay', () => {
    const srt = `1
00:00:01,500 --> 00:00:04,000
Hello FlickFusion!
`;
    const vtt = convertSrtToVtt(srt);
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(vtt).toContain('00:00:01.500 --> 00:00:04.000');

    const cues = parseSubtitleCues(srt);
    expect(cues).toEqual([{ startSec: 1.5, endSec: 4, text: 'Hello FlickFusion!' }]);
  });

  it('normalizes extensionless Android video picks and formats durations', () => {
    const asset = normalizeMobileVideoAsset({
      uri: 'content://media/external/video/100045',
      name: '100045',
      mimeType: 'video/mp4',
    });
    expect(asset.name).toBe('100045.mp4');
    expect(asset.type).toBe('video/mp4');
    expect(formatDuration(2067)).toBe('34:27');
  });

  it('validates Phase 4 push tokens, scheduled rooms, voice calls, and relay access options', () => {
    expect(
      registerPushTokenSchema.parse({ pushToken: 'ExponentPushToken[smoke123456]' }).pushToken,
    ).toBe('ExponentPushToken[smoke123456]');

    expect(
      startCallSchema.parse({ callType: 'DIRECT_VOICE', conversationId: crypto.randomUUID() })
        .callType,
    ).toBe('DIRECT_VOICE');

    expect(
      createWatchRoomSchema.parse({
        name: 'Weekend Watch',
        visibility: 'PUBLIC',
        scheduledFor: new Date(Date.now() + 3600_000).toISOString(),
      }).visibility,
    ).toBe('PUBLIC');

    expect(streamAccessQuerySchema.parse({ mode: 'relay' }).mode).toBe('relay');
    expect(SOCKET_EVENTS.CALL_OFFER).toBe('call:offer');
    expect(SOCKET_EVENTS.VOICE_JOIN).toBe('voice:join');
    expect(SOCKET_EVENTS.NOTIFICATION_NEW).toBe('notification:new');
  });

  it('validates Phase 5 AI assistant, subtitle generation, translation, and semantic search schemas', () => {
    const mediaId = crypto.randomUUID();
    const subId = crypto.randomUUID();

    expect(
      generateSubtitlesSchema.parse({ mediaId, modelSize: 'base' }).modelSize,
    ).toBe('base');

    expect(
      translateSubtitlesSchema.parse({
        mediaId,
        sourceSubtitleId: subId,
        targetLanguage: 'hi',
      }).targetLanguage,
    ).toBe('hi');

    expect(
      aiAssistantQuerySchema.parse({
        mediaId,
        question: 'Who is speaking?',
        currentPositionSec: 42,
      }).currentPositionSec,
    ).toBe(42);

    expect(
      semanticSearchQuerySchema.parse({
        query: 'reactor alarm scene',
        limit: 5,
      }).limit,
    ).toBe(5);
  });
});
