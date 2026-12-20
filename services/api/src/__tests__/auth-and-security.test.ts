import crypto from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface UserRow {
  id: string;
  email: string;
  username: string;
  passwordHash: string | null;
  googleId: string | null;
  role: 'USER' | 'MODERATOR' | 'ADMIN';
  emailVerified: boolean;
  isActive: boolean;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface ProfileRow {
  id: string;
  userId: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  presenceStatus: 'ONLINE' | 'AWAY' | 'DO_NOT_DISTURB' | 'OFFLINE';
  lastSeenAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface PreferenceRow {
  id: string;
  userId: string;
  profileVisibility: 'PUBLIC' | 'FRIENDS_ONLY' | 'PRIVATE';
  showWatchHistory: boolean;
  showOnlineStatus: boolean;
  allowFriendRequests: boolean;
  emailNotifications: boolean;
  pushNotifications: boolean;
  preferredSubtitleLang: string;
  autoplayNext: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface DeviceRow {
  id: string;
  userId: string;
  deviceName: string;
  platform: 'WEB' | 'ANDROID' | 'IOS' | 'WINDOWS_HOST' | 'OTHER';
  lastIp: string | null;
  userAgent: string | null;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface SessionRow {
  id: string;
  userId: string;
  deviceId: string;
  refreshTokenHash: string;
  tokenFamily: string;
  ipAddress: string | null;
  userAgent: string | null;
  lastActiveAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokeReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface AuthTokenRow {
  id: string;
  userId: string;
  type: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET';
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

type QueryRecord = Record<string, unknown>;

const store = {
  users: [] as UserRow[],
  profiles: [] as ProfileRow[],
  preferences: [] as PreferenceRow[],
  devices: [] as DeviceRow[],
  sessions: [] as SessionRow[],
  authTokens: [] as AuthTokenRow[],
};

function resetStore() {
  store.users = [];
  store.profiles = [];
  store.preferences = [];
  store.devices = [];
  store.sessions = [];
  store.authTokens = [];
}

function attachUserRelations(user: UserRow, include?: QueryRecord) {
  if (!include) return { ...user };
  return {
    ...user,
    ...(include.profile
      ? { profile: store.profiles.find((p) => p.userId === user.id) ?? null }
      : {}),
    ...(include.preferences
      ? { preferences: store.preferences.find((p) => p.userId === user.id) ?? null }
      : {}),
    ...(include.devices ? { devices: store.devices.filter((d) => d.userId === user.id) } : {}),
    ...(include.sessions ? { sessions: store.sessions.filter((s) => s.userId === user.id) } : {}),
    ...(include.collections ? { collections: [] } : {}),
    ...(include.playlists ? { playlists: [] } : {}),
    ...(include.watchHistory ? { watchHistory: [] } : {}),
    ...(include.favourites ? { favourites: [] } : {}),
    ...(include.ratings ? { ratings: [] } : {}),
    ...(include.notifications ? { notifications: [] } : {}),
  };
}

const mockPrisma: {
  $queryRaw: ReturnType<typeof vi.fn>;
  $disconnect: ReturnType<typeof vi.fn>;
  $transaction: ReturnType<typeof vi.fn>;
  user: Record<string, ReturnType<typeof vi.fn>>;
  userProfile: Record<string, ReturnType<typeof vi.fn>>;
  userPreference: Record<string, ReturnType<typeof vi.fn>>;
  device: Record<string, ReturnType<typeof vi.fn>>;
  session: Record<string, ReturnType<typeof vi.fn>>;
  authToken: Record<string, ReturnType<typeof vi.fn>>;
  blockedUser: Record<string, ReturnType<typeof vi.fn>>;
  friendship: Record<string, ReturnType<typeof vi.fn>>;
} = {
  $queryRaw: vi.fn(async () => [{ '?column?': 1 }]),
  $disconnect: vi.fn(async () => undefined),
  $transaction: vi.fn(),
  user: {
    findUnique: vi.fn(async ({ where, include }: { where: QueryRecord; include?: QueryRecord }) => {
      const user = store.users.find(
        (u) =>
          (where.id && u.id === where.id) ||
          (where.email && u.email === where.email) ||
          (where.username && u.username === where.username),
      );
      return user ? attachUserRelations(user, include) : null;
    }),
    findUniqueOrThrow: vi.fn(async ({ where, include }: { where: QueryRecord; include?: QueryRecord }) => {
      const found = await mockPrisma.user.findUnique({ where, include });
      if (!found) throw new Error('Not found');
      return found;
    }),
    findFirst: vi.fn(async ({ where, include }: { where: QueryRecord; include?: QueryRecord }) => {
      const idFilter = where.id as { not?: string } | undefined;
      const orClauses = where.OR as QueryRecord[] | undefined;
      const user = store.users.find((u) => {
        if (where.deletedAt === null && u.deletedAt !== null) return false;
        if (idFilter?.not && u.id === idFilter.not) return false;
        if (where.username && u.username !== where.username) return false;
        if (orClauses) {
          return orClauses.some(
            (clause) =>
              (clause.email && u.email === clause.email) ||
              (clause.username && u.username === clause.username) ||
              (clause.googleId && u.googleId === clause.googleId),
          );
        }
        return true;
      });
      return user ? attachUserRelations(user, include) : null;
    }),
    create: vi.fn(async ({ data, include }: { data: QueryRecord; include?: QueryRecord }) => {
      const now = new Date();
      const user: UserRow = {
        id: crypto.randomUUID(),
        email: String(data.email),
        username: String(data.username),
        passwordHash: (data.passwordHash as string | null) ?? null,
        googleId: (data.googleId as string | null) ?? null,
        role: (data.role as UserRow['role']) ?? 'USER',
        emailVerified: Boolean(data.emailVerified),
        isActive: (data.isActive as boolean | undefined) ?? true,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      store.users.push(user);

      const profileCreate = (data.profile as { create?: QueryRecord } | undefined)?.create;
      if (profileCreate) {
        store.profiles.push({
          id: crypto.randomUUID(),
          userId: user.id,
          displayName: String(profileCreate.displayName),
          bio: (profileCreate.bio as string | null) ?? null,
          avatarUrl: (profileCreate.avatarUrl as string | null) ?? null,
          presenceStatus: (profileCreate.presenceStatus as ProfileRow['presenceStatus']) ?? 'OFFLINE',
          lastSeenAt: (profileCreate.lastSeenAt as Date | null) ?? null,
          createdAt: now,
          updatedAt: now,
        });
      }

      const prefCreate = (data.preferences as { create?: QueryRecord } | undefined)?.create;
      if (prefCreate) {
        store.preferences.push({
          id: crypto.randomUUID(),
          userId: user.id,
          profileVisibility: 'PUBLIC',
          showWatchHistory: true,
          showOnlineStatus: true,
          allowFriendRequests: true,
          emailNotifications: true,
          pushNotifications: true,
          preferredSubtitleLang: 'en',
          autoplayNext: true,
          ...(prefCreate as Partial<PreferenceRow>),
          createdAt: now,
          updatedAt: now,
        });
      }

      return attachUserRelations(user, include);
    }),
    update: vi.fn(async ({ where, data, include }: { where: { id: string }; data: Partial<UserRow>; include?: QueryRecord }) => {
      const user = store.users.find((u) => u.id === where.id);
      if (!user) throw new Error('User not found');
      Object.assign(user, data, { updatedAt: new Date() });
      return attachUserRelations(user, include);
    }),
    delete: vi.fn(async ({ where }: { where: { id: string } }) => {
      const idx = store.users.findIndex((u) => u.id === where.id);
      if (idx === -1) throw new Error('User not found');
      const [removed] = store.users.splice(idx, 1);
      store.profiles = store.profiles.filter((p) => p.userId !== where.id);
      store.preferences = store.preferences.filter((p) => p.userId !== where.id);
      store.sessions = store.sessions.filter((s) => s.userId !== where.id);
      store.devices = store.devices.filter((d) => d.userId !== where.id);
      return removed;
    }),
  },
  userProfile: {
    findUnique: vi.fn(async ({ where }: { where: { userId: string } }) => {
      return store.profiles.find((p) => p.userId === where.userId) ?? null;
    }),
    update: vi.fn(async ({ where, data }: { where: { userId: string }; data: Partial<ProfileRow> }) => {
      const profile = store.profiles.find((p) => p.userId === where.userId);
      if (!profile) throw new Error('Profile not found');
      Object.assign(profile, data, { updatedAt: new Date() });
      return { ...profile };
    }),
    updateMany: vi.fn(async ({ where, data }: { where: { userId: string }; data: Partial<ProfileRow> }) => {
      let count = 0;
      for (const p of store.profiles) {
        if (p.userId === where.userId) {
          Object.assign(p, data, { updatedAt: new Date() });
          count++;
        }
      }
      return { count };
    }),
    upsert: vi.fn(async ({ where, update, create }: { where: { userId: string }; update: Partial<ProfileRow>; create: Partial<ProfileRow> & { userId: string; displayName: string } }) => {
      const existing = store.profiles.find((p) => p.userId === where.userId);
      if (existing) {
        Object.assign(existing, update, { updatedAt: new Date() });
        return { ...existing };
      }
      const created: ProfileRow = {
        id: crypto.randomUUID(),
        userId: create.userId,
        displayName: create.displayName,
        bio: create.bio ?? null,
        avatarUrl: null,
        presenceStatus: 'ONLINE',
        lastSeenAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      store.profiles.push(created);
      return created;
    }),
  },
  userPreference: {
    upsert: vi.fn(async ({ where, update, create }: { where: { userId: string }; update: Partial<PreferenceRow>; create: Partial<PreferenceRow> & { userId: string } }) => {
      const existing = store.preferences.find((p) => p.userId === where.userId);
      if (existing) {
        Object.assign(existing, update, { updatedAt: new Date() });
        return { ...existing };
      }
      const created: PreferenceRow = {
        id: crypto.randomUUID(),
        userId: create.userId,
        profileVisibility: create.profileVisibility ?? 'PUBLIC',
        showWatchHistory: create.showWatchHistory ?? true,
        showOnlineStatus: create.showOnlineStatus ?? true,
        allowFriendRequests: create.allowFriendRequests ?? true,
        emailNotifications: create.emailNotifications ?? true,
        pushNotifications: create.pushNotifications ?? true,
        preferredSubtitleLang: create.preferredSubtitleLang ?? 'en',
        autoplayNext: create.autoplayNext ?? true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      store.preferences.push(created);
      return created;
    }),
  },
  device: {
    create: vi.fn(async ({ data }: { data: Partial<DeviceRow> & { userId: string; deviceName: string } }) => {
      const now = new Date();
      const row: DeviceRow = {
        id: crypto.randomUUID(),
        userId: data.userId,
        deviceName: data.deviceName,
        platform: data.platform ?? 'WEB',
        lastIp: data.lastIp ?? null,
        userAgent: data.userAgent ?? null,
        lastSeenAt: data.lastSeenAt ?? now,
        createdAt: now,
        updatedAt: now,
      };
      store.devices.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<DeviceRow> }) => {
      const row = store.devices.find((d) => d.id === where.id);
      if (!row) throw new Error('Device not found');
      Object.assign(row, data, { updatedAt: new Date() });
      return row;
    }),
  },
  session: {
    create: vi.fn(async ({ data }: { data: Partial<SessionRow> & { userId: string; deviceId: string; refreshTokenHash: string; tokenFamily: string; expiresAt: Date } }) => {
      const now = new Date();
      const row: SessionRow = {
        id: data.id ?? crypto.randomUUID(),
        userId: data.userId,
        deviceId: data.deviceId,
        refreshTokenHash: data.refreshTokenHash,
        tokenFamily: data.tokenFamily,
        ipAddress: data.ipAddress ?? null,
        userAgent: data.userAgent ?? null,
        lastActiveAt: now,
        expiresAt: data.expiresAt,
        revokedAt: null,
        revokeReason: null,
        createdAt: now,
        updatedAt: now,
      };
      store.sessions.push(row);
      return row;
    }),
    findUnique: vi.fn(async ({ where, include, select }: { where: { id: string }; include?: { user?: { include?: QueryRecord }; device?: boolean }; select?: QueryRecord }) => {
      const row = store.sessions.find((s) => s.id === where.id);
      if (!row) return null;
      const user = store.users.find((u) => u.id === row.userId);
      if (select) {
        return {
          ...row,
          user: user
            ? { isActive: user.isActive, deletedAt: user.deletedAt, role: user.role }
            : null,
        };
      }
      return {
        ...row,
        ...(include?.user ? { user: user ? attachUserRelations(user, include.user.include) : null } : {}),
        ...(include?.device ? { device: store.devices.find((d) => d.id === row.deviceId) } : {}),
      };
    }),
    findMany: vi.fn(async ({ where, include }: { where: { userId: string; revokedAt?: null; expiresAt?: { gt: Date } }; include?: { device?: boolean } }) => {
      return store.sessions
        .filter(
          (s) =>
            s.userId === where.userId &&
            (where.revokedAt === null ? s.revokedAt === null : true) &&
            (where.expiresAt?.gt ? s.expiresAt > where.expiresAt.gt : true),
        )
        .map((s) => ({
          ...s,
          ...(include?.device ? { device: store.devices.find((d) => d.id === s.deviceId) } : {}),
        }));
    }),
    count: vi.fn(async ({ where }: { where: { userId: string; revokedAt?: null; expiresAt?: { gt: Date } } }) => {
      return store.sessions.filter(
        (s) =>
          s.userId === where.userId &&
          (where.revokedAt === null ? s.revokedAt === null : true) &&
          (where.expiresAt?.gt ? s.expiresAt > where.expiresAt.gt : true),
      ).length;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<SessionRow> }) => {
      const row = store.sessions.find((s) => s.id === where.id);
      if (!row) throw new Error('Session not found');
      Object.assign(row, data, { updatedAt: new Date() });
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: { where: { userId?: string; tokenFamily?: string; revokedAt?: null }; data: Partial<SessionRow> }) => {
      let count = 0;
      for (const s of store.sessions) {
        const matchesUser = where.userId ? s.userId === where.userId : true;
        const matchesFamily = where.tokenFamily ? s.tokenFamily === where.tokenFamily : true;
        const matchesRevoked = where.revokedAt === null ? s.revokedAt === null : true;
        if (matchesUser && matchesFamily && matchesRevoked) {
          Object.assign(s, data, { updatedAt: new Date() });
          count++;
        }
      }
      return { count };
    }),
  },
  authToken: {
    findUnique: vi.fn(async ({ where, include }: { where: { tokenHash: string }; include?: { user?: { include?: QueryRecord } } }) => {
      const token = store.authTokens.find((t) => t.tokenHash === where.tokenHash);
      if (!token) return null;
      const user = store.users.find((u) => u.id === token.userId);
      return {
        ...token,
        ...(include?.user && user ? { user: attachUserRelations(user, include.user.include) } : {}),
      };
    }),
    create: vi.fn(async ({ data }: { data: Omit<AuthTokenRow, 'id' | 'usedAt' | 'createdAt'> }) => {
      const row: AuthTokenRow = {
        id: crypto.randomUUID(),
        userId: data.userId,
        type: data.type,
        tokenHash: data.tokenHash,
        expiresAt: data.expiresAt,
        usedAt: null,
        createdAt: new Date(),
      };
      store.authTokens.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<AuthTokenRow> }) => {
      const row = store.authTokens.find((t) => t.id === where.id);
      if (!row) throw new Error('AuthToken not found');
      Object.assign(row, data);
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: { where: { userId: string; type: AuthTokenRow['type']; usedAt: null }; data: Partial<AuthTokenRow> }) => {
      let count = 0;
      for (const t of store.authTokens) {
        if (t.userId === where.userId && t.type === where.type && t.usedAt === null) {
          Object.assign(t, data);
          count++;
        }
      }
      return { count };
    }),
  },
  blockedUser: {
    findFirst: vi.fn(async () => null),
  },
  friendship: {
    findUnique: vi.fn(async () => null),
  },
};

mockPrisma.$transaction = vi.fn(async (input: unknown) => {
  if (typeof input === 'function') {
    return (input as (tx: typeof mockPrisma) => Promise<unknown>)(mockPrisma);
  }
  return Promise.all(input as Promise<unknown>[]);
});

vi.mock('../lib/prisma.js', () => ({
  prisma: mockPrisma,
}));

const { createApp } = await import('../app.js');

describe('FlickFusion Phase 1 API Integration', () => {
  const app = createApp();

  beforeEach(() => {
    resetStore();
  });

  it('returns healthy status from /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.dependencies.database).toBe('connected');
    expect(res.body.data.dependencies.googleOAuth).toBe('not_configured');
  });

  it('registers, verifies email, logs in, rotates refresh tokens, and revokes on token replay', async () => {
    const registerRes = await request(app).post('/api/auth/register').send({
      email: 'maya@flickfusion.dev',
      username: 'maya_cinema',
      displayName: 'Maya Chen',
      password: 'Password123',
      deviceName: 'Windows Laptop',
      platform: 'WEB',
    });

    expect(registerRes.status).toBe(201);
    expect(registerRes.body.data.user.username).toBe('maya_cinema');
    expect(registerRes.body.data.user.emailVerified).toBe(false);
    const verifyToken = registerRes.body.data.devEmailVerificationToken;
    expect(verifyToken).toBeTruthy();

    const dupRes = await request(app).post('/api/auth/register').send({
      email: 'maya2@flickfusion.dev',
      username: 'maya_cinema',
      displayName: 'Maya 2',
      password: 'Password123',
    });
    expect(dupRes.status).toBe(409);

    const verifyRes = await request(app).post('/api/auth/verify-email').send({ token: verifyToken });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.user.emailVerified).toBe(true);

    const loginRes = await request(app).post('/api/auth/login').send({
      emailOrUsername: 'maya_cinema',
      password: 'Password123',
      platform: 'ANDROID',
      deviceName: 'Pixel Phone',
    });
    expect(loginRes.status).toBe(200);
    const token1 = loginRes.body.data.tokens.refreshToken;
    const access1 = loginRes.body.data.tokens.accessToken;
    expect(token1).toBeTruthy();

    const refreshRes = await request(app).post('/api/auth/refresh').send({ refreshToken: token1 });
    expect(refreshRes.status).toBe(200);
    const token2 = refreshRes.body.data.tokens.refreshToken;
    expect(token2).not.toBe(token1);

    const replayRes = await request(app).post('/api/auth/refresh').send({ refreshToken: token1 });
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    const meAfterReplay = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${access1}`);
    expect(meAfterReplay.status).toBe(401);
  });

  it('supports forgot password and password reset (revoking prior sessions)', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      email: 'reset@flickfusion.dev',
      username: 'reset_user',
      displayName: 'Reset User',
      password: 'Password123',
    });
    const oldAccess = reg.body.data.tokens.accessToken;

    const forgot = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'reset@flickfusion.dev' });
    expect(forgot.status).toBe(200);
    const resetToken = forgot.body.data.devPasswordResetToken;

    const reset = await request(app).post('/api/auth/reset-password').send({
      token: resetToken,
      newPassword: 'NewPassword456',
    });
    expect(reset.status).toBe(200);

    const meRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${oldAccess}`);
    expect(meRes.status).toBe(401);

    const loginNew = await request(app).post('/api/auth/login').send({
      emailOrUsername: 'reset@flickfusion.dev',
      password: 'NewPassword456',
    });
    expect(loginNew.status).toBe(200);
  });

  it('enforces profile privacy, session ownership, avatar validation, export, and account deletion', async () => {
    const userARes = await request(app).post('/api/auth/register').send({
      email: 'alice@flickfusion.dev',
      username: 'alice_ff',
      displayName: 'Alice',
      password: 'Password123',
    });
    const userBRes = await request(app).post('/api/auth/register').send({
      email: 'bob@flickfusion.dev',
      username: 'bob_ff',
      displayName: 'Bob',
      password: 'Password123',
    });

    const tokenA = userARes.body.data.tokens.accessToken;
    const sessionA = userARes.body.data.sessionId;
    const tokenB = userBRes.body.data.tokens.accessToken;

    const profilePatch = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ bio: 'Secret indie watchlist' });
    expect(profilePatch.status).toBe(200);

    const settingsPatch = await request(app)
      .patch('/api/settings')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ profileVisibility: 'PRIVATE', showOnlineStatus: false });
    expect(settingsPatch.status).toBe(200);

    const publicView = await request(app)
      .get('/api/users/alice_ff')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(publicView.status).toBe(200);
    expect(publicView.body.data.isRestricted).toBe(true);
    expect(publicView.body.data.bio).toBeNull();
    expect(publicView.body.data.presenceStatus).toBe('HIDDEN');

    const crossRevoke = await request(app)
      .delete(`/api/devices/${sessionA}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(crossRevoke.status).toBe(403);

    const badAvatar = await request(app)
      .post('/api/users/me/avatar')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('avatar', Buffer.from('not-actually-a-png-file'), {
        filename: 'fake.png',
        contentType: 'image/png',
      });
    expect(badAvatar.status).toBe(400);
    expect(badAvatar.body.error.code).toBe('INVALID_IMAGE_BYTES');

    const traversal = await request(app).get('/api/users/avatars/..%2F..%2Fpackage.json');
    expect(traversal.status).toBe(400);

    const exportRes = await request(app)
      .get('/api/users/me/export')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.body.data.account.username).toBe('alice_ff');

    const delRes = await request(app)
      .delete('/api/users/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ password: 'Password123', confirmationText: 'DELETE' });
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted).toBe(true);
  });

  it('returns graceful 503 for unconfigured Google OAuth', async () => {
    const res = await request(app).post('/api/auth/google').send({
      idToken: 'fake_google_id_token_value_12345',
    });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('GOOGLE_OAUTH_NOT_CONFIGURED');
  });
});
