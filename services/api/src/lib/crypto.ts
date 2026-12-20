import crypto from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import jwt from 'jsonwebtoken';
import type { UserRole } from '@flickfusion/shared-types';
import { env } from '../config/env.js';

const ARGON2_OPTIONS = {
  algorithm: 2, // Argon2id
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
} as const;

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  role: UserRole;
  jti: string;
  type: 'access';
}

export async function hashPassword(plainPassword: string): Promise<string> {
  return hash(plainPassword, ARGON2_OPTIONS);
}

export async function verifyPassword(passwordHash: string, plainPassword: string): Promise<boolean> {
  try {
    return await verify(passwordHash, plainPassword);
  } catch {
    return false;
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function timingSafeEqualHex(aHex: string, bHex: string): boolean {
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length === 0 || aBuf.length !== bBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function generateOpaqueSecret(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

export function buildCompositeRefreshToken(sessionId: string, secret: string): string {
  return `${sessionId}.${secret}`;
}

export function parseCompositeRefreshToken(
  token: string,
): { sessionId: string; secret: string } | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) {
    return null;
  }
  const sessionId = token.slice(0, dotIdx);
  const secret = token.slice(dotIdx + 1);
  if (!sessionId || !secret || secret.includes('.')) {
    return null;
  }
  return { sessionId, secret };
}

export function signAccessToken(input: {
  userId: string;
  sessionId: string;
  role: UserRole;
}): { token: string; expiresInSeconds: number } {
  const payload: AccessTokenPayload = {
    sub: input.userId,
    sid: input.sessionId,
    role: input.role,
    jti: crypto.randomUUID(),
    type: 'access',
  };

  const token = jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    issuer: 'flickfusion-api',
    audience: 'flickfusion-clients',
  });

  return {
    token,
    expiresInSeconds: 15 * 60,
  };
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    issuer: 'flickfusion-api',
    audience: 'flickfusion-clients',
  });

  if (typeof decoded === 'string' || decoded.type !== 'access' || !decoded.sub || !decoded.sid) {
    throw new Error('Invalid access token claims');
  }

  return decoded as AccessTokenPayload;
}
