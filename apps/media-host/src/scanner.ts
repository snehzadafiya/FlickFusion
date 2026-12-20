import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { FLICKFUSION_LIMITS } from '@flickfusion/config';
import { generateVideoThumbnail, probeMediaFile } from '@flickfusion/config/ffmpeg';
import type { IndexedLocalEntry } from './config.js';
import { HOST_THUMBNAIL_DIR } from './config.js';

const MIME_MAP: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
};

export function isPathInsideAuthorizedFolders(
  targetPath: string,
  authorizedFolders: string[],
): boolean {
  const resolvedTarget = path.resolve(targetPath);
  return authorizedFolders.some((folder) => {
    const resolvedFolder = path.resolve(folder);
    const normalizedFolder = resolvedFolder.endsWith(path.sep)
      ? resolvedFolder
      : `${resolvedFolder}${path.sep}`;
    return resolvedTarget.toLowerCase().startsWith(normalizedFolder.toLowerCase());
  });
}

async function walkDirectory(dir: string, results: string[] = []): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkDirectory(full, results);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (FLICKFUSION_LIMITS.allowedVideoExtensions.includes(ext as '.mp4')) {
        results.push(full);
      }
    }
  }
  return results;
}

async function findSidecarSubtitles(videoAbsPath: string) {
  const dir = path.dirname(videoAbsPath);
  const baseName = path.basename(videoAbsPath, path.extname(videoAbsPath));
  const files = await fs.readdir(dir).catch(() => []);
  const subs: { language: string; label: string; absPath: string }[] = [];

  for (const file of files) {
    const ext = path.extname(file).toLowerCase();
    if (!FLICKFUSION_LIMITS.allowedSubtitleExtensions.includes(ext as '.srt')) continue;
    const stem = path.basename(file, ext);
    if (stem === baseName || stem.startsWith(`${baseName}.`)) {
      const langPart = stem === baseName ? 'en' : stem.slice(baseName.length + 1);
      subs.push({
        language: langPart.slice(0, 10) || 'en',
        label: langPart.toUpperCase(),
        absPath: path.join(dir, file),
      });
    }
  }
  return subs;
}

export async function scanAuthorizedFolders(
  authorizedFolders: string[],
  ffmpegPath?: string,
  ffprobePath?: string,
): Promise<Record<string, IndexedLocalEntry>> {
  const indexed: Record<string, IndexedLocalEntry> = {};

  for (const folder of authorizedFolders) {
    const resolvedFolder = path.resolve(folder);
    const stat = await fs.stat(resolvedFolder).catch(() => null);
    if (!stat?.isDirectory()) continue;

    const videoFiles = await walkDirectory(resolvedFolder);
    for (const absPath of videoFiles) {
      if (!isPathInsideAuthorizedFolders(absPath, authorizedFolders)) continue;

      const fileStat = await fs.stat(absPath).catch(() => null);
      if (!fileStat) continue;

      const ext = path.extname(absPath).toLowerCase();
      const relativeKey = crypto.createHash('sha1').update(absPath).digest('hex').slice(0, 20);
      const title = path.basename(absPath, ext).replace(/[._]+/g, ' ').trim();

      let probed: Awaited<ReturnType<typeof probeMediaFile>> | null = null;
      try {
        probed = await probeMediaFile(absPath, ffprobePath);
      } catch {
        probed = null;
      }

      const thumbFile = `${relativeKey}.jpg`;
      const thumbAbs = path.join(HOST_THUMBNAIL_DIR, thumbFile);
      let hasThumb = false;
      try {
        await generateVideoThumbnail(absPath, thumbAbs, probed?.durationSec ?? 0, ffmpegPath);
        hasThumb = true;
      } catch {
        hasThumb = false;
      }

      const subtitleFiles = await findSidecarSubtitles(absPath);

      indexed[relativeKey] = {
        relativeKey,
        absPath,
        title: title || path.basename(absPath),
        durationSec: probed?.durationSec ?? 0,
        mimeType: MIME_MAP[ext] ?? 'video/mp4',
        containerFormat: probed?.containerFormat ?? ext.replace('.', ''),
        videoCodec: probed?.videoCodec ?? null,
        audioCodec: probed?.audioCodec ?? null,
        width: probed?.width ?? null,
        height: probed?.height ?? null,
        bitrateKbps: probed?.bitrateKbps ?? null,
        fileSizeBytes: probed?.fileSizeBytes ?? fileStat.size,
        thumbnailFileName: hasThumb ? thumbFile : null,
        subtitleFiles,
      };
    }
  }

  return indexed;
}
