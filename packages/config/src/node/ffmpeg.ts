import { execFile } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const resolvedBinaryCache = new Map<string, string>();

function listWindowsFallbackDirs(): string[] {
  const dirs: string[] = [];
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const wingetLinks = path.join(localAppData, 'Microsoft', 'WinGet', 'Links');
  dirs.push(wingetLinks);

  const wingetPkgs = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
  try {
    for (const pkg of fsSync.readdirSync(wingetPkgs)) {
      if (!pkg.toLowerCase().includes('ffmpeg')) continue;
      const pkgDir = path.join(wingetPkgs, pkg);
      dirs.push(pkgDir, path.join(pkgDir, 'bin'));
      try {
        for (const sub of fsSync.readdirSync(pkgDir)) {
          dirs.push(path.join(pkgDir, sub, 'bin'));
        }
      } catch {
        // Ignore unreadable package subdirectories
      }
    }
  } catch {
    // WinGet directory may not exist
  }

  dirs.push(
    'C:\\ffmpeg\\bin',
    'C:\\Program Files\\ffmpeg\\bin',
    'C:\\ProgramData\\chocolatey\\bin',
    path.join(os.homedir(), 'scoop', 'shims'),
  );
  return dirs;
}

/** Resolves bare `ffmpeg`/`ffprobe` names via PATH and common Windows WinGet/package locations. */
export function resolveFfmpegBinary(
  configuredBin: string,
  toolName: 'ffmpeg' | 'ffprobe',
): string {
  const trimmed = configuredBin.trim() || toolName;
  if (trimmed.includes('/') || trimmed.includes('\\')) {
    return trimmed;
  }

  const cacheKey = `${process.platform}:${trimmed}:${toolName}`;
  const cached = resolvedBinaryCache.get(cacheKey);
  if (cached) return cached;

  const isWin = process.platform === 'win32';
  const exeName = isWin && !trimmed.toLowerCase().endsWith('.exe') ? `${trimmed}.exe` : trimmed;
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);

  for (const dir of pathDirs) {
    const candidate = path.join(dir, exeName);
    if (fsSync.existsSync(candidate)) {
      resolvedBinaryCache.set(cacheKey, candidate);
      return candidate;
    }
  }

  if (isWin) {
    const fallbackName = `${toolName}.exe`;
    for (const dir of listWindowsFallbackDirs()) {
      const candidate = path.join(dir, fallbackName);
      if (fsSync.existsSync(candidate)) {
        resolvedBinaryCache.set(cacheKey, candidate);
        return candidate;
      }
    }
  }

  return trimmed;
}

export interface ProbedMediaInfo {
  durationSec: number;
  containerFormat: string | null;
  videoCodec: string | null;
  audioCodec: string | null;
  width: number | null;
  height: number | null;
  bitrateKbps: number | null;
  fileSizeBytes: number | null;
  rawJson: Record<string, unknown>;
}

interface FFprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
}

interface FFprobeOutput {
  format?: {
    duration?: string;
    format_name?: string;
    bit_rate?: string;
    size?: string;
  };
  streams?: FFprobeStream[];
}

export async function probeMediaFile(
  filePath: string,
  ffprobeBin = process.env.FFPROBE_PATH || 'ffprobe',
): Promise<ProbedMediaInfo> {
  const bin = resolveFfmpegBinary(ffprobeBin, 'ffprobe');
  const { stdout } = await execFileAsync(
    bin,
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { timeout: 30000, maxBuffer: 4 * 1024 * 1024 },
  );

  const parsed = JSON.parse(stdout) as FFprobeOutput;
  const videoStream = parsed.streams?.find((s) => s.codec_type === 'video');
  const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');

  const durationSec = Math.max(0, Math.round(Number(parsed.format?.duration ?? 0)));
  const bitRate = Number(parsed.format?.bit_rate ?? 0);
  const size = Number(parsed.format?.size ?? 0);

  return {
    durationSec: Number.isFinite(durationSec) ? durationSec : 0,
    containerFormat: parsed.format?.format_name?.split(',')[0] ?? null,
    videoCodec: videoStream?.codec_name ?? null,
    audioCodec: audioStream?.codec_name ?? null,
    width: typeof videoStream?.width === 'number' ? videoStream.width : null,
    height: typeof videoStream?.height === 'number' ? videoStream.height : null,
    bitrateKbps: Number.isFinite(bitRate) && bitRate > 0 ? Math.round(bitRate / 1000) : null,
    fileSizeBytes: Number.isFinite(size) && size > 0 ? size : null,
    rawJson: parsed as unknown as Record<string, unknown>,
  };
}

export function isDirectlyStreamable(
  extOrContainer: string | null,
  videoCodec: string | null,
  audioCodec: string | null,
): boolean {
  const c = (extOrContainer ?? '').toLowerCase();
  const v = (videoCodec ?? '').toLowerCase();
  const a = (audioCodec ?? '').toLowerCase();

  const okContainer = c.includes('mp4') || c.includes('webm') || c.includes('mov');
  const okVideo = !v || v === 'h264' || v === 'vp8' || v === 'vp9' || v === 'av1';
  const okAudio = !a || a === 'aac' || a === 'mp3' || a === 'opus' || a === 'vorbis';
  return okContainer && okVideo && okAudio;
}

export async function generateVideoThumbnail(
  inputPath: string,
  outputPath: string,
  durationSec = 0,
  ffmpegBin = process.env.FFMPEG_PATH || 'ffmpeg',
): Promise<void> {
  const bin = resolveFfmpegBinary(ffmpegBin, 'ffmpeg');
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  const seekSec = durationSec >= 10 ? Math.min(30, Math.floor(durationSec * 0.1)) : 1;

  try {
    await execFileAsync(
      bin,
      [
        '-y',
        '-ss',
        String(seekSec),
        '-i',
        inputPath,
        '-vframes',
        '1',
        '-vf',
        'scale=640:-2',
        '-q:v',
        '3',
        '-update',
        '1',
        outputPath,
      ],
      { timeout: 30000 },
    );
  } catch {
    await execFileAsync(
      bin,
      [
        '-y',
        '-ss',
        '0',
        '-i',
        inputPath,
        '-vframes',
        '1',
        '-vf',
        'scale=640:-2',
        '-q:v',
        '3',
        '-update',
        '1',
        outputPath,
      ],
      { timeout: 30000 },
    );
  }
}

export async function transcodeVideoToHls(
  inputPath: string,
  outputDir: string,
  ffmpegBin = process.env.FFMPEG_PATH || 'ffmpeg',
): Promise<string> {
  const bin = resolveFfmpegBinary(ffmpegBin, 'ffmpeg');
  await fs.mkdir(outputDir, { recursive: true });
  const playlistPath = path.join(outputDir, 'master.m3u8');
  const segmentPattern = path.join(outputDir, 'seg_%04d.ts');

  await execFileAsync(
    bin,
    [
      '-y',
      '-i',
      inputPath,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-ac',
      '2',
      '-f',
      'hls',
      '-hls_time',
      '6',
      '-hls_playlist_type',
      'vod',
      '-hls_segment_filename',
      segmentPattern,
      playlistPath,
    ],
    { timeout: 10 * 60 * 1000 },
  );

  return playlistPath;
}

export function parseHttpRange(rangeHeader: string | undefined, fileSize: number) {
  if (!rangeHeader) return null;
  const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return 'invalid' as const;

  const start = match[1] ? Number(match[1]) : 0;
  const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start > end ||
    end >= fileSize
  ) {
    return 'invalid' as const;
  }

  return { start, end };
}
