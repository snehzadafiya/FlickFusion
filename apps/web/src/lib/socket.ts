import { io, type Socket } from 'socket.io-client';
import { measureBestClockOffsetMs } from '@flickfusion/config';
import { SOCKET_EVENTS } from '@flickfusion/shared-types';
import { API_BASE_URL, apiClient } from './api';

let socketInstance: Socket | null = null;
let serverClockOffsetMs = 0;

function resolveSocketOrigin(): string {
  if (API_BASE_URL.startsWith('http://') || API_BASE_URL.startsWith('https://')) {
    return API_BASE_URL.replace(/\/api\/?$/, '');
  }
  return window.location.origin;
}

export function getServerClockOffsetMs(): number {
  return serverClockOffsetMs;
}

export async function syncServerClock(socket: Socket): Promise<number> {
  const bestOffset = await measureBestClockOffsetMs(
    () =>
      new Promise<number | null>((resolve) => {
        const timer = window.setTimeout(() => resolve(null), 2500);
        socket.emit(
          SOCKET_EVENTS.TIME_PING,
          {},
          (ack?: { ok?: boolean; data?: { serverTimeMs?: number } }) => {
            window.clearTimeout(timer);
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

export async function connectWebSocket(): Promise<Socket | null> {
  let token = await apiClient.getAccessToken();
  if (!token) {
    token = await apiClient.refreshAccessToken();
  }
  if (!token) return null;

  if (socketInstance) {
    socketInstance.auth = { token };
    if (!socketInstance.connected) {
      socketInstance.connect();
    }
    return socketInstance;
  }

  const socket = io(resolveSocketOrigin(), {
    auth: { token },
    withCredentials: true,
    transports: ['polling', 'websocket'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });

  socket.on('connect', () => {
    void syncServerClock(socket);
  });

  socket.on('connect_error', async () => {
    const refreshed = await apiClient.refreshAccessToken();
    if (refreshed) {
      socket.auth = { token: refreshed };
    }
  });

  socketInstance = socket;
  return socket;
}

export function disconnectWebSocket(): void {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}
