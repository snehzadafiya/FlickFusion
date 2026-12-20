import { execFile } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  EventDeduplicator,
  computeDriftCorrection,
  formatDuration,
  projectPlaybackPosition,
} from '@flickfusion/config';
import {
  generateVideoThumbnail,
  isDirectlyStreamable,
  parseHttpRange,
  probeMediaFile,
  resolveFfmpegBinary,
  transcodeVideoToHls,
} from '@flickfusion/config/ffmpeg';

const execFileAsync = promisify(execFile);

function findInstalledFfmpeg(): { ffmpeg: string; ffprobe: string } | null {
  const localPkg = path.join(
    os.homedir(),
    'AppData',
    'Local',
    'Microsoft',
    'WinGet',
    'Packages',
    'Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe',
    'ffmpeg-9.1-full_build',
    'bin',
  );
  const ff = path.join(localPkg, 'ffmpeg.exe');
  const fp = path.join(localPkg, 'ffprobe.exe');
  if (fsSync.existsSync(ff) && fsSync.existsSync(fp)) {
    return { ffmpeg: ff, ffprobe: fp };
  }
  return null;
}

describe('@flickfusion/media-worker helpers', () => {
  it('detects directly playable vs transcode-required formats', () => {
    expect(isDirectlyStreamable('mp4', 'h264', 'aac')).toBe(true);
    expect(isDirectlyStreamable('webm', 'vp9', 'opus')).toBe(true);
    expect(isDirectlyStreamable('matroska', 'hevc', 'ac3')).toBe(false);
    expect(isDirectlyStreamable('avi', 'mpeg4', 'mp3')).toBe(false);
  });

  it('parses HTTP byte range headers safely', () => {
    expect(parseHttpRange('bytes=0-1023', 4096)).toEqual({ start: 0, end: 1023 });
    expect(parseHttpRange('bytes=500-', 4096)).toEqual({ start: 500, end: 4095 });
    expect(parseHttpRange('bytes=5000-6000', 4096)).toBe('invalid');
  });

  it('formats video durations and preserves explicit ffmpeg paths', () => {
    expect(formatDuration(15)).toBe('0:15');
    expect(formatDuration(2067)).toBe('34:27');
    expect(formatDuration(3661)).toBe('1:01:01');
    expect(resolveFfmpegBinary('C:\\custom\\ffmpeg.exe', 'ffmpeg')).toBe('C:\\custom\\ffmpeg.exe');
    if (findInstalledFfmpeg()) {
      expect(resolveFfmpegBinary('ffprobe', 'ffprobe').toLowerCase()).toContain('ffprobe.exe');
    }

    const projected = projectPlaybackPosition(
      { isPlaying: true, positionSec: 10, playbackRate: 1.5, serverTimeMs: 1000 },
      5000,
    );
    expect(projected).toBe(16);
    expect(computeDriftCorrection(15.6, 16, 0.85).action).toBe('none');
    expect(computeDriftCorrection(12, 16, 0.85).action).toBe('seek');
    const dedupe = new EventDeduplicator(5);
    expect(dedupe.hasSeenOrAdd('evt-1')).toBe(false);
    expect(dedupe.hasSeenOrAdd('evt-1')).toBe(true);
  });

  const bins = findInstalledFfmpeg();
  it.skipIf(!bins)(
    'probes real video metadata, extracts JPEG thumbnail, and transcodes HLS segments with FFmpeg',
    async () => {
      const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-ffmpeg-real-'));
      const sampleMp4 = path.join(tmp, 'sample.mp4');
      const thumbJpg = path.join(tmp, 'thumb.jpg');
      const hlsDir = path.join(tmp, 'hls');

      await execFileAsync(bins!.ffmpeg, [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=2:size=320x180:rate=24',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=2',
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        '-shortest',
        sampleMp4,
      ]);

      const probed = await probeMediaFile(sampleMp4, bins!.ffprobe);
      expect(probed.durationSec).toBeGreaterThanOrEqual(1);
      expect(probed.videoCodec).toBe('h264');
      expect(probed.width).toBe(320);
      expect(probed.height).toBe(180);

      await generateVideoThumbnail(sampleMp4, thumbJpg, probed.durationSec, bins!.ffmpeg);
      const jpgBytes = await fs.readFile(thumbJpg);
      expect(jpgBytes[0]).toBe(0xff);
      expect(jpgBytes[1]).toBe(0xd8);

      const playlistPath = await transcodeVideoToHls(sampleMp4, hlsDir, bins!.ffmpeg);
      const m3u8 = await fs.readFile(playlistPath, 'utf8');
      expect(m3u8).toContain('#EXTM3U');
      expect(m3u8).toContain('seg_0000.ts');

      await fs.rm(tmp, { recursive: true, force: true });
    },
    30000,
  );
});
