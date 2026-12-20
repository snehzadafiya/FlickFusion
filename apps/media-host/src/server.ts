import { execFile } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import cors from 'cors';
import dotenv from 'dotenv';
import express, { type Express, type Request, type Response } from 'express';
import helmet from 'helmet';
import pino from 'pino';
import QRCode from 'qrcode';
import { io as createRelaySocket, type Socket as RelaySocket } from 'socket.io-client';
import { convertSrtToVtt } from '@flickfusion/config';
import { parseHttpRange, transcodeVideoToHls } from '@flickfusion/config/ffmpeg';
import {
  HOST_HLS_DIR,
  HOST_THUMBNAIL_DIR,
  detectLanIpv4,
  loadHostState,
  saveHostState,
  type IndexedLocalEntry,
  type MediaHostPersistedState,
} from './config.js';
import { isPathInsideAuthorizedFolders, scanAuthorizedFolders } from './scanner.js';
import { renderMediaHostDashboardHtml } from './ui.js';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const execFileAsync = promisify(execFile);
const logger = pino({
  level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
  redact: {
    paths: ['*.token', '*.accessToken', '*.hostSecret', '*.secret'],
    censor: '[REDACTED]',
  },
});

function pipeHostFileStream(
  absPath: string,
  req: Request,
  res: Response,
  range?: { start: number; end: number },
): void {
  const stream = range
    ? fsSync.createReadStream(absPath, { start: range.start, end: range.end })
    : fsSync.createReadStream(absPath);
  const cleanup = () => {
    if (!stream.destroyed) stream.destroy();
  };
  req.on('close', cleanup);
  stream.on('close', () => req.off('close', cleanup));
  stream.on('error', () => {
    req.off('close', cleanup);
    if (!res.headersSent) res.status(500).end();
    else if (!res.writableEnded) res.end();
  });
  stream.pipe(res);
}

const verifiedTokenCache = new Map<string, { expiresAtMs: number; relativeKey: string }>();
let hostRelaySocket: RelaySocket | null = null;

function connectHostRelay(state: MediaHostPersistedState) {
  if (process.env.NODE_ENV === 'test' || !state.hostId || !state.hostSecret) {
    return;
  }
  const apiOrigin = state.apiBaseUrl.replace(/\/api\/?$/, '');
  if (hostRelaySocket) {
    hostRelaySocket.disconnect();
    hostRelaySocket = null;
  }
  const socket = createRelaySocket(`${apiOrigin}/host-relay`, {
    auth: { hostId: state.hostId, hostSecret: state.hostSecret },
    transports: ['polling', 'websocket'],
    reconnection: true,
    reconnectionDelay: 2000,
  });

  socket.on(
    'host:stream_range',
    async (
      reqPayload: { sourceId: string; relativeKey: string; start: number; end: number },
      ack?: (res: Record<string, unknown>) => void,
    ) => {
      if (typeof ack !== 'function') return;
      try {
        const entry =
          findEntryForSource(state, reqPayload.sourceId) ??
          findEntryForSource(state, reqPayload.relativeKey);
        if (!entry || !isPathInsideAuthorizedFolders(entry.absPath, state.authorizedFolders)) {
          ack({ ok: false, error: 'Unauthorized or missing media entry on host' });
          return;
        }
        const stat = await fs.stat(entry.absPath).catch(() => null);
        if (!stat) {
          ack({ ok: false, error: 'Media file missing on host disk' });
          return;
        }
        const maxChunk = 1024 * 1024;
        const start = Math.max(0, Math.min(Number(reqPayload.start) || 0, Math.max(0, stat.size - 1)));
        const rawEnd = Number.isFinite(reqPayload.end) ? Number(reqPayload.end) : start + maxChunk - 1;
        const end = Math.max(start, Math.min(rawEnd, start + maxChunk - 1, stat.size - 1));
        const length = end - start + 1;
        const buf = Buffer.alloc(length);
        const handle = await fs.open(entry.absPath, 'r');
        try {
          await handle.read(buf, 0, length, start);
        } finally {
          await handle.close();
        }
        ack({
          ok: true,
          contentType: entry.mimeType,
          totalSize: stat.size,
          start,
          end,
          chunkBase64: buf.toString('base64'),
        });
      } catch (err) {
        ack({
          ok: false,
          error: err instanceof Error ? err.message : 'Host range read error',
        });
      }
    },
  );

  hostRelaySocket = socket;
}

function findEntryForSource(
  state: MediaHostPersistedState,
  sourceIdOrKey: string,
): IndexedLocalEntry | null {
  if (state.indexedEntries[sourceIdOrKey]) {
    return state.indexedEntries[sourceIdOrKey];
  }
  return Object.values(state.indexedEntries).find((e) => e.sourceId === sourceIdOrKey) ?? null;
}

async function authorizeLanStream(
  state: MediaHostPersistedState,
  sourceIdOrKey: string,
  token: string,
): Promise<IndexedLocalEntry | null> {
  if (!token) return null;

  const cacheKey = `${sourceIdOrKey}:${token}`;
  const cached = verifiedTokenCache.get(cacheKey);
  if (cached && cached.expiresAtMs > Date.now()) {
    return findEntryForSource(state, cached.relativeKey) ?? findEntryForSource(state, sourceIdOrKey);
  }

  if (!state.hostId || !state.hostSecret) {
    return null;
  }

  try {
    const res = await fetch(`${state.apiBaseUrl}/stream/verify-host-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-host-id': state.hostId,
        'x-host-secret': state.hostSecret,
      },
      body: JSON.stringify({ token, sourceId: sourceIdOrKey }),
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as {
      success: boolean;
      data?: { valid: boolean; relativeKey: string };
    };
    if (!payload.success || !payload.data?.valid) return null;

    verifiedTokenCache.set(cacheKey, {
      expiresAtMs: Date.now() + 3 * 60 * 1000,
      relativeKey: payload.data.relativeKey,
    });

    return (
      findEntryForSource(state, payload.data.relativeKey) ??
      findEntryForSource(state, sourceIdOrKey)
    );
  } catch {
    return null;
  }
}

export async function createMediaHostApp(initialState?: MediaHostPersistedState): Promise<{
  app: Express;
  getState: () => MediaHostPersistedState;
}> {
  const state = initialState ?? (await loadHostState());
  const app = express();

  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );
  app.use(cors());
  app.use(express.json({ limit: '512kb' }));

  app.get('/', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderMediaHostDashboardHtml());
  });

  app.get('/lan-info', (_req, res) => {
    res.json({
      service: '@flickfusion/media-host',
      hostId: state.hostId,
      hostName: state.hostName,
      localIp: detectLanIpv4(),
      port: state.port,
      online: true,
    });
  });

  app.get('/local/status', (_req, res) => {
    res.json({
      apiBaseUrl: state.apiBaseUrl,
      hostId: state.hostId,
      hostName: state.hostName,
      localIp: detectLanIpv4(),
      port: state.port,
      authorizedFolders: state.authorizedFolders,
      indexedEntries: state.indexedEntries,
    });
  });

  app.post('/local/auth', async (req, res) => {
    try {
      const { apiBaseUrl, emailOrUsername, password } = req.body as {
        apiBaseUrl?: string;
        emailOrUsername?: string;
        password?: string;
      };
      if (apiBaseUrl) {
        state.apiBaseUrl = apiBaseUrl.replace(/\/+$/, '');
      }
      const loginRes = await fetch(`${state.apiBaseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailOrUsername,
          password,
          platform: 'WINDOWS_HOST',
          deviceName: state.hostName,
        }),
      });
      const loginJson = (await loginRes.json()) as {
        success: boolean;
        data?: {
          user: { username: string };
          tokens: { accessToken: string; refreshToken?: string };
        };
        error?: { message: string };
      };
      if (!loginRes.ok || !loginJson.success || !loginJson.data) {
        res.status(401).json({ error: loginJson.error?.message || 'Sign in failed' });
        return;
      }

      state.accessToken = loginJson.data.tokens.accessToken;
      state.refreshToken = loginJson.data.tokens.refreshToken ?? null;

      const regRes = await fetch(`${state.apiBaseUrl}/media/hosts/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${state.accessToken}`,
        },
        body: JSON.stringify({
          hostName: state.hostName,
          localIp: detectLanIpv4(),
          port: state.port,
          sharedFolders: state.authorizedFolders,
        }),
      });
      const regJson = (await regRes.json()) as {
        success: boolean;
        data?: { host: { id: string }; hostSecret: string };
        error?: { message: string };
      };
      if (!regRes.ok || !regJson.success || !regJson.data) {
        res.status(500).json({ error: regJson.error?.message || 'Host registration failed' });
        return;
      }

      state.hostId = regJson.data.host.id;
      state.hostSecret = regJson.data.hostSecret;
      await saveHostState(state);
      connectHostRelay(state);

      res.json({ username: loginJson.data.user.username, hostId: state.hostId });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Auth error' });
    }
  });

  app.post('/local/pick-folder', async (_req, res) => {
    if (process.platform !== 'win32') {
      res.status(400).json({ error: 'Native folder picker is only available on Windows' });
      return;
    }
    try {
      const psScript =
        "Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = 'Select a folder to authorize for FlickFusion streaming'; if ($d.ShowDialog() -eq 'OK') { Write-Output $d.SelectedPath }";
      const { stdout } = await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-STA',
        '-Command',
        psScript,
      ]);
      res.json({ folderPath: stdout.trim() || null });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Folder picker failed' });
    }
  });

  app.post('/local/folders', async (req, res) => {
    const folderPath = String((req.body as { folderPath?: string }).folderPath ?? '').trim();
    if (!folderPath) {
      res.status(400).json({ error: 'Folder path is required' });
      return;
    }
    const resolved = path.resolve(folderPath);
    const stat = await fs.stat(resolved).catch(() => null);
    if (!stat?.isDirectory()) {
      res.status(400).json({ error: 'Selected path is not an accessible directory' });
      return;
    }
    if (!state.authorizedFolders.includes(resolved)) {
      state.authorizedFolders.push(resolved);
      await saveHostState(state);
    }
    res.json({ authorizedFolders: state.authorizedFolders });
  });

  app.delete('/local/folders', async (req, res) => {
    const folderPath = path.resolve(
      String((req.body as { folderPath?: string }).folderPath ?? ''),
    );
    state.authorizedFolders = state.authorizedFolders.filter((f) => path.resolve(f) !== folderPath);
    await saveHostState(state);
    res.json({ authorizedFolders: state.authorizedFolders });
  });

  app.post('/local/scan', async (_req, res) => {
    try {
      const scanned = await scanAuthorizedFolders(
        state.authorizedFolders,
        process.env.FFMPEG_PATH,
        process.env.FFPROBE_PATH,
      );
      state.indexedEntries = scanned;
      await saveHostState(state);

      let syncedCount = 0;
      if (state.hostId && state.accessToken) {
        const items = Object.values(scanned).map((entry) => ({
          relativeKey: entry.relativeKey,
          title: entry.title,
          durationSec: entry.durationSec,
          mimeType: entry.mimeType,
          containerFormat: entry.containerFormat ?? undefined,
          videoCodec: entry.videoCodec ?? undefined,
          audioCodec: entry.audioCodec ?? undefined,
          width: entry.width ?? undefined,
          height: entry.height ?? undefined,
          bitrateKbps: entry.bitrateKbps ?? undefined,
          fileSizeBytes: entry.fileSizeBytes,
          thumbnailUrl: entry.thumbnailFileName
            ? `/thumbnails/${entry.thumbnailFileName}`
            : undefined,
          transcodeStatus: 'READY' as const,
        }));

        const syncRes = await fetch(`${state.apiBaseUrl}/media/hosts/${state.hostId}/index`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${state.accessToken}`,
          },
          body: JSON.stringify({ items }),
        });
        if (syncRes.ok) {
          const syncJson = (await syncRes.json()) as { data?: { indexedCount: number } };
          syncedCount = syncJson.data?.indexedCount ?? 0;
        }
      }

      res.json({ localCount: Object.keys(scanned).length, syncedCount });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Scan failed' });
    }
  });

  app.post('/local/pairing-code', async (_req, res) => {
    if (!state.hostId || !state.accessToken) {
      res.status(401).json({ error: 'Sign in and register this PC first' });
      return;
    }
    const apiRes = await fetch(`${state.apiBaseUrl}/media/hosts/${state.hostId}/pairing-code`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${state.accessToken}` },
    });
    const payload = (await apiRes.json()) as {
      success: boolean;
      data?: { pairingCode: string; qrPayload: string; localIp: string; port: number };
      error?: { message: string };
    };
    if (!apiRes.ok || !payload.success || !payload.data) {
      res.status(400).json({ error: payload.error?.message || 'Could not generate pairing code' });
      return;
    }
    const qrDataUrl = await QRCode.toDataURL(payload.data.qrPayload, { width: 220, margin: 1 });
    res.json({ ...payload.data, qrDataUrl });
  });

  app.get('/local/connections', async (_req, res) => {
    if (!state.hostId || !state.accessToken) {
      res.json({ connections: [] });
      return;
    }
    const apiRes = await fetch(`${state.apiBaseUrl}/media/hosts/${state.hostId}/connections`, {
      headers: { Authorization: `Bearer ${state.accessToken}` },
    });
    const payload = (await apiRes.json()) as { data?: { connections: unknown[] } };
    res.json({ connections: payload.data?.connections ?? [] });
  });

  app.delete('/local/connections/:connId', async (req, res) => {
    if (!state.hostId || !state.accessToken) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }
    await fetch(
      `${state.apiBaseUrl}/media/hosts/${state.hostId}/connections/${encodeURIComponent(req.params.connId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${state.accessToken}` },
      },
    );
    verifiedTokenCache.clear();
    res.json({ disconnected: true });
  });

  // Public thumbnail cache endpoint for paired host UI
  app.get('/thumbnails/:fileName', (req, res) => {
    const name = String(req.params.fileName ?? '');
    if (!/^[a-f0-9]+\.jpg$/i.test(name)) {
      res.status(400).json({ error: 'Invalid thumbnail filename' });
      return;
    }
    const abs = path.resolve(HOST_THUMBNAIL_DIR, name);
    if (!abs.startsWith(HOST_THUMBNAIL_DIR + path.sep) || !fsSync.existsSync(abs)) {
      res.status(404).json({ error: 'Thumbnail not found' });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(abs);
  });

  // Authenticated LAN HTTP Range video endpoint
  app.get('/stream/:sourceId', async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const entry = await authorizeLanStream(state, String(req.params.sourceId ?? ''), token);
    if (!entry) {
      res.status(401).json({ error: 'Unauthorized LAN stream request' });
      return;
    }

    if (!isPathInsideAuthorizedFolders(entry.absPath, state.authorizedFolders)) {
      res.status(403).json({ error: 'Media path is outside authorized folders' });
      return;
    }

    const stat = await fs.stat(entry.absPath).catch(() => null);
    if (!stat) {
      res.status(404).json({ error: 'Media file no longer exists on disk' });
      return;
    }

    const range = parseHttpRange(req.headers.range, stat.size);
    if (range === 'invalid') {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
      return;
    }

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', entry.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (!range) {
      res.setHeader('Content-Length', String(stat.size));
      res.status(200);
      pipeHostFileStream(entry.absPath, req, res);
      return;
    }

    res.status(206);
    res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${stat.size}`);
    res.setHeader('Content-Length', String(range.end - range.start + 1));
    pipeHostFileStream(entry.absPath, req, res, { start: range.start, end: range.end });
  });

  // Authenticated on-demand HLS transcoding for incompatible containers (MKV, AVI, MOV)
  app.get('/hls/:sourceId/:segment', async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const sourceId = String(req.params.sourceId ?? '');
    const segment = String(req.params.segment ?? '');
    const entry = await authorizeLanStream(state, sourceId, token);
    if (!entry) {
      res.status(401).json({ error: 'Unauthorized LAN HLS request' });
      return;
    }
    if (!isPathInsideAuthorizedFolders(entry.absPath, state.authorizedFolders)) {
      res.status(403).json({ error: 'Media path is outside authorized folders' });
      return;
    }
    if (!/^[a-zA-Z0-9_-]+\.(m3u8|ts)$/.test(segment)) {
      res.status(400).json({ error: 'Invalid HLS segment name' });
      return;
    }

    const outDir = path.resolve(HOST_HLS_DIR, entry.relativeKey);
    const playlistAbs = path.join(outDir, 'master.m3u8');
    if (!fsSync.existsSync(playlistAbs)) {
      await transcodeVideoToHls(entry.absPath, outDir, process.env.FFMPEG_PATH);
    }

    const assetAbs = path.resolve(outDir, segment);
    if (!assetAbs.startsWith(outDir + path.sep) || !fsSync.existsSync(assetAbs)) {
      res.status(404).json({ error: 'HLS asset not found' });
      return;
    }

    if (segment.endsWith('.m3u8')) {
      const raw = await fs.readFile(assetAbs, 'utf8');
      const rewritten = raw.replace(
        /^(seg_\d+\.ts)$/gm,
        `$1?token=${encodeURIComponent(token)}`,
      );
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Cache-Control', 'private, no-cache');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(rewritten);
      return;
    }

    res.setHeader('Content-Type', 'video/mp2t');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    pipeHostFileStream(assetAbs, req, res);
  });

  app.get('/subtitles/:relativeKey/:idx', async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const relativeKey = String(req.params.relativeKey ?? '');
    const entry = await authorizeLanStream(state, relativeKey, token);
    if (!entry) {
      res.status(401).json({ error: 'Unauthorized LAN subtitle request' });
      return;
    }
    const idx = Number(req.params.idx);
    const sub = Number.isInteger(idx) && idx >= 0 ? entry.subtitleFiles[idx] : undefined;
    if (!sub || !isPathInsideAuthorizedFolders(sub.absPath, state.authorizedFolders)) {
      res.status(404).json({ error: 'Subtitle not found' });
      return;
    }
    const raw = await fs.readFile(sub.absPath, 'utf8');
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(convertSrtToVtt(raw));
  });

  return {
    app,
    getState: () => state,
  };
}

async function bootstrap() {
  const { app, getState } = await createMediaHostApp();
  const state = getState();
  const server = http.createServer(app);
  connectHostRelay(state);

  server.listen(state.port, '0.0.0.0', () => {
    const lanIp = detectLanIpv4();
    logger.info(
      {
        dashboard: `http://localhost:${state.port}`,
        lanStreamBase: `http://${lanIp}:${state.port}`,
      },
      'FlickFusion Windows Media Host running',
    );
  });

  setInterval(() => {
    const current = getState();
    if (!current.hostId || !current.accessToken) return;
    void fetch(`${current.apiBaseUrl}/media/hosts/${current.hostId}/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${current.accessToken}`,
      },
      body: JSON.stringify({
        localIp: detectLanIpv4(),
        port: current.port,
        sharedFolders: current.authorizedFolders,
        isOnline: true,
      }),
    }).catch(() => undefined);
  }, 15000);
}

if (process.env.NODE_ENV !== 'test') {
  bootstrap().catch((err) => {
    logger.error({ err }, 'Failed to start Windows Media Host');
    process.exit(1);
  });
}
