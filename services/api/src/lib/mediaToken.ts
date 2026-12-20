import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { FLICKFUSION_LIMITS } from '@flickfusion/config';
import { env } from '../config/env.js';

export interface MediaStreamTokenPayload {
  sub: string;
  mediaId: string;
  sourceId: string;
  roomId?: string;
  type: 'media_stream';
}

export function signMediaStreamToken(input: {
  userId: string;
  mediaId: string;
  sourceId: string;
  roomId?: string;
  secret?: string;
  ttlMinutes?: number;
}): { token: string; expiresAt: string } {
  const ttlMinutes = input.ttlMinutes ?? FLICKFUSION_LIMITS.mediaStreamTokenMinutes;
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();

  const payload: MediaStreamTokenPayload = {
    sub: input.userId,
    mediaId: input.mediaId,
    sourceId: input.sourceId,
    ...(input.roomId ? { roomId: input.roomId } : {}),
    type: 'media_stream',
  };

  const token = jwt.sign(payload, input.secret ?? env.MEDIA_TOKEN_SECRET, {
    expiresIn: `${ttlMinutes}m`,
    issuer: 'flickfusion-api',
    audience: 'flickfusion-stream',
  });

  return { token, expiresAt };
}

export function verifyMediaStreamToken(
  token: string,
  secret = env.MEDIA_TOKEN_SECRET,
): MediaStreamTokenPayload {
  const decoded = jwt.verify(token, secret, {
    issuer: 'flickfusion-api',
    audience: 'flickfusion-stream',
  });

  if (
    typeof decoded === 'string' ||
    decoded.type !== 'media_stream' ||
    !decoded.sub ||
    !decoded.mediaId ||
    !decoded.sourceId
  ) {
    throw new Error('Invalid media stream token');
  }

  return decoded as MediaStreamTokenPayload;
}

export function generatePairingCode(): string {
  const num = crypto.randomInt(100000, 999999);
  return `FF-${num}`;
}
