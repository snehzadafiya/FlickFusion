import type { Socket } from 'socket.io';
import { AppError } from '../lib/errors.js';

export interface HostRelayRangeRequest {
  sourceId: string;
  relativeKey: string;
  start: number;
  end: number;
}

export interface HostRelayRangeResponse {
  ok: boolean;
  error?: string;
  statusCode?: number;
  contentType?: string;
  totalSize?: number;
  start?: number;
  end?: number;
  chunkBase64?: string;
}

const activeHostSockets = new Map<string, Socket>();

export function registerHostRelaySocket(hostId: string, socket: Socket): void {
  const existing = activeHostSockets.get(hostId);
  if (existing && existing.id !== socket.id) {
    existing.disconnect(true);
  }
  activeHostSockets.set(hostId, socket);
}

export function unregisterHostRelaySocket(hostId: string, socketId: string): void {
  const current = activeHostSockets.get(hostId);
  if (current && current.id === socketId) {
    activeHostSockets.delete(hostId);
  }
}

export function isHostRelayConnected(hostId: string): boolean {
  const s = activeHostSockets.get(hostId);
  return Boolean(s && s.connected);
}

export async function requestHostRangeChunk(
  hostId: string,
  reqPayload: HostRelayRangeRequest,
  timeoutMs = 15000,
): Promise<{
  contentType: string;
  totalSize: number;
  start: number;
  end: number;
  buffer: Buffer;
}> {
  const socket = activeHostSockets.get(hostId);
  if (!socket || !socket.connected) {
    throw new AppError(
      503,
      'HOST_RELAY_OFFLINE',
      'Windows Media Host remote relay tunnel is offline. Keep your laptop Media Host running or switch to Local Wi-Fi streaming.',
    );
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new AppError(503, 'HOST_RELAY_TIMEOUT', 'Remote media host timed out serving byte range'));
    }, timeoutMs);

    socket.emit('host:stream_range', reqPayload, (res?: HostRelayRangeResponse) => {
      clearTimeout(timer);
      if (!res || !res.ok || !res.chunkBase64 || res.totalSize === undefined) {
        reject(new AppError(503, 'HOST_RELAY_FAILED', res?.error || 'Remote host stream failed'));
        return;
      }
      resolve({
        contentType: res.contentType || 'video/mp4',
        totalSize: res.totalSize,
        start: res.start ?? reqPayload.start,
        end: res.end ?? reqPayload.end,
        buffer: Buffer.from(res.chunkBase64, 'base64'),
      });
    });
  });
}
