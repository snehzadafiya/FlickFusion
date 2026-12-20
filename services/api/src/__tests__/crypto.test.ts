import { describe, expect, it } from 'vitest';
import {
  buildCompositeRefreshToken,
  generateOpaqueSecret,
  hashPassword,
  parseCompositeRefreshToken,
  sha256Hex,
  signAccessToken,
  timingSafeEqualHex,
  verifyAccessToken,
  verifyPassword,
} from '../lib/crypto.js';

describe('crypto helpers', () => {
  it('hashes and verifies passwords with Argon2id', async () => {
    const hash = await hashPassword('FlickFusion123!');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'FlickFusion123!')).toBe(true);
    expect(await verifyPassword(hash, 'WrongPassword123!')).toBe(false);
  });

  it('signs and verifies access JWTs and rejects tampering', () => {
    const { token, expiresInSeconds } = signAccessToken({
      userId: 'user-123',
      sessionId: 'sess-456',
      role: 'USER',
    });

    expect(expiresInSeconds).toBe(900);
    const decoded = verifyAccessToken(token);
    expect(decoded.sub).toBe('user-123');
    expect(decoded.sid).toBe('sess-456');
    expect(decoded.role).toBe('USER');

    const tampered = `${token.slice(0, -4)}abcd`;
    expect(() => verifyAccessToken(tampered)).toThrow();
  });

  it('builds and parses composite refresh tokens cleanly', () => {
    const secret = generateOpaqueSecret(24);
    const composite = buildCompositeRefreshToken('session-1', secret);
    const parsed = parseCompositeRefreshToken(composite);
    expect(parsed).toEqual({ sessionId: 'session-1', secret });
    expect(parseCompositeRefreshToken('malformed-token')).toBeNull();
    expect(parseCompositeRefreshToken('a.b.c')).toBeNull();
  });

  it('compares sha256 hex digests in constant time', () => {
    const h1 = sha256Hex('token-alpha');
    const h2 = sha256Hex('token-beta');
    expect(timingSafeEqualHex(h1, h1)).toBe(true);
    expect(timingSafeEqualHex(h1, h2)).toBe(false);
  });
});
