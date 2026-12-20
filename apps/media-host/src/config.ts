import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export interface IndexedLocalEntry {
  relativeKey: string;
  absPath: string;
  title: string;
  durationSec: number;
  mimeType: string;
  containerFormat: string | null;
  videoCodec: string | null;
  audioCodec: string | null;
  width: number | null;
  height: number | null;
  bitrateKbps: number | null;
  fileSizeBytes: number;
  thumbnailFileName: string | null;
  subtitleFiles: { language: string; label: string; absPath: string }[];
  sourceId?: string;
}

export interface MediaHostPersistedState {
  apiBaseUrl: string;
  hostId: string | null;
  hostSecret: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  hostName: string;
  port: number;
  authorizedFolders: string[];
  indexedEntries: Record<string, IndexedLocalEntry>;
}

export const HOST_DATA_DIR = path.join(os.homedir(), '.flickfusion-host');
export const HOST_STATE_FILE = path.join(HOST_DATA_DIR, 'state.json');
export const HOST_THUMBNAIL_DIR = path.join(HOST_DATA_DIR, 'thumbnails');
export const HOST_HLS_DIR = path.join(HOST_DATA_DIR, 'hls');

export function detectLanIpv4(): string {
  const nets = os.networkInterfaces();
  const candidates: { address: string; score: number }[] = [];

  for (const [ifaceName, entries] of Object.entries(nets)) {
    if (!entries) continue;
    const lower = ifaceName.toLowerCase();
    const isVirtual =
      lower.includes('vethernet') ||
      lower.includes('wsl') ||
      lower.includes('virtual') ||
      lower.includes('hyper-v') ||
      lower.includes('docker');

    for (const item of entries) {
      if (item.family !== 'IPv4' || item.internal) continue;
      let score = isVirtual ? 1 : 10;
      if (lower.includes('wi-fi') || lower.includes('wifi') || lower.includes('wlan')) score += 10;
      if (item.address.startsWith('192.168.') || item.address.startsWith('10.')) score += 5;
      candidates.push({ address: item.address, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address ?? '127.0.0.1';
}

export function defaultState(): MediaHostPersistedState {
  return {
    apiBaseUrl: process.env.API_BASE_URL
      ? `${process.env.API_BASE_URL.replace(/\/+$/, '')}/api`
      : 'http://localhost:4000/api',
    hostId: null,
    hostSecret: null,
    accessToken: null,
    refreshToken: null,
    hostName: os.hostname() || 'Windows-Media-Host',
    port: Number(process.env.MEDIA_HOST_PORT || 4747),
    authorizedFolders: [],
    indexedEntries: {},
  };
}

export async function loadHostState(): Promise<MediaHostPersistedState> {
  await fs.mkdir(HOST_DATA_DIR, { recursive: true });
  await fs.mkdir(HOST_THUMBNAIL_DIR, { recursive: true });
  await fs.mkdir(HOST_HLS_DIR, { recursive: true });

  try {
    const raw = await fs.readFile(HOST_STATE_FILE, 'utf8');
    return { ...defaultState(), ...(JSON.parse(raw) as Partial<MediaHostPersistedState>) };
  } catch {
    return defaultState();
  }
}

export async function saveHostState(state: MediaHostPersistedState): Promise<void> {
  await fs.mkdir(HOST_DATA_DIR, { recursive: true });
  await fs.writeFile(HOST_STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
}
