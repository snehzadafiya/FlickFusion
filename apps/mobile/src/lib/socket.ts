import { io, type Socket } from 'socket.io-client';
import { measureBestClockOffsetMs } from '@flickfusion/config';
import { SOCKET_EVENTS } from '@flickfusion/shared-types';
import { mobileApiClient } from './api';

let mobileSocket: Socket | null = null;
let serverClockOffsetMs = 0;

function resolveMobileSocketUrl(): string {
  return mobileApiClient.getBaseUrl().replace(/\/api\/?$/, '');
}

export function getMobileClockOffsetMs(): number {
  return serverClockOffsetMs;
}

export async function syncMobileClock(socket: Socket): Promise<number> {
  const bestOffset = await measureBestClockOffsetMs(
    () =>
      new Promise<number | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), 2500);
        socket.emit(
          SOCKET_EVENTS.TIME_PING,
          {},
          (ack?: { ok?: boolean; data?: { serverTimeMs?: number } }) => {
            clearTimeout(timer);
            if (ack?.ok && typeof ack.data?.serverTimeMs === 'number') {
              resolve(ack.data.serverTimeMs);
            } else {
              resolve(null);
            }
          },
        );
      }),
  );
  if (bestOffset !== null) {
    serverClockOffsetMs = bestOffset;
  }
  return serverClockOffsetMs;
}

export async function connectMobileSocket(): Promise<Socket | null> {
  let token = await mobileApiClient.getAccessToken();
  if (!token) {
    token = await mobileApiClient.refreshAccessToken();
  }
  if (!token) return null;

  if (mobileSocket) {
    mobileSocket.auth = { token };
    if (!mobileSocket.connected) {
      mobileSocket.connect();
    }
    return mobileSocket;
  }

  const socket = io(resolveMobileSocketUrl(), {
    auth: { token },
    transports: ['polling', 'websocket'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });

  socket.on('connect', () => {
    void syncMobileClock(socket);
  });

  socket.on('connect_error', async () => {
    const refreshed = await mobileApiClient.refreshAccessToken();
    if (refreshed) {
      socket.auth = { token: refreshed };
    }
  });

  mobileSocket = socket;
  return socket;
}

export function disconnectMobileSocket(): void {
  if (mobileSocket) {
    mobileSocket.disconnect();
    mobileSocket = null;
  }
}
