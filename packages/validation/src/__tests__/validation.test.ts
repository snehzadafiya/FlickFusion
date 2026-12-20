import { describe, expect, it } from 'vitest';
import {
  createCollectionSchema,
  createPlaylistSchema,
  createWatchRoomSchema,
  deleteAccountSchema,
  loginSchema,
  mediaFilterQuerySchema,
  pairMediaHostSchema,
  registerSchema,
  sendFriendRequestSchema,
  sendMessageSchema,
  updateProfileSchema,
  updateSettingsSchema,
  updateWatchProgressSchema,
} from '../index.js';

describe('@flickfusion/validation', () => {
  it('normalizes valid registration payload', () => {
    const parsed = registerSchema.parse({
      email: ' Alex@Example.COM ',
      username: 'Alex_Watch',
      displayName: 'Alex Rivera',
      password: 'Password123',
    });

    expect(parsed.email).toBe('alex@example.com');
    expect(parsed.username).toBe('alex_watch');
    expect(parsed.displayName).toBe('Alex Rivera');
  });

  it('rejects weak passwords and invalid usernames', () => {
    const result = registerSchema.safeParse({
      email: 'bad-email',
      username: '1invalid!',
      displayName: 'A',
      password: 'weak',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = result.error.flatten().fieldErrors;
      expect(fields.email).toBeDefined();
      expect(fields.username).toBeDefined();
      expect(fields.displayName).toBeDefined();
      expect(fields.password).toBeDefined();
    }
  });

  it('requires non-empty update payloads for profile and settings', () => {
    expect(updateProfileSchema.safeParse({}).success).toBe(false);
    expect(updateSettingsSchema.safeParse({}).success).toBe(false);
    expect(
      updateSettingsSchema.parse({
        profileVisibility: 'FRIENDS_ONLY',
        showOnlineStatus: false,
      }),
    ).toEqual({
      profileVisibility: 'FRIENDS_ONLY',
      showOnlineStatus: false,
    });
  });

  it('enforces DELETE confirmation string for account deletion', () => {
    expect(deleteAccountSchema.safeParse({ confirmationText: 'NOPE' }).success).toBe(false);
    expect(
      deleteAccountSchema.safeParse({
        confirmationText: 'DELETE',
        password: 'Password123',
      }).success,
    ).toBe(true);
  });

  it('validates login payloads', () => {
    expect(
      loginSchema.safeParse({
        emailOrUsername: 'alex_watch',
        password: 'Password123',
        platform: 'ANDROID',
      }).success,
    ).toBe(true);
  });

  it('validates Phase 2 media filters, collections, playlists, progress, and pairing', () => {
    const filters = mediaFilterQuerySchema.parse({
      search: 'sintel',
      favouriteOnly: 'true',
      page: '2',
    });
    expect(filters.favouriteOnly).toBe(true);
    expect(filters.page).toBe(2);

    expect(createCollectionSchema.parse({ name: 'Sci-Fi Vault' }).name).toBe('Sci-Fi Vault');
    expect(createPlaylistSchema.parse({ name: 'Friday Marathon' }).isPublic).toBe(false);
    expect(updateWatchProgressSchema.parse({ positionSec: 125, durationSec: 600 }).positionSec).toBe(
      125,
    );
    expect(
      pairMediaHostSchema.parse({
        pairingCode: 'FF-924810',
        hostIp: '192.168.1.25',
        hostPort: 4747,
      }).hostPort,
    ).toBe(4747);
  });

  it('validates Phase 3 watch rooms, friends, and messages schemas', () => {
    expect(
      createWatchRoomSchema.parse({ name: 'Movie Night', visibility: 'PRIVATE' }).maxParticipants,
    ).toBe(12);
    expect(sendFriendRequestSchema.safeParse({}).success).toBe(false);
    expect(sendMessageSchema.parse({ content: 'Hello!' }).type).toBe('TEXT');
  });
});
