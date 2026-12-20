export interface SubtitleCue {
  startSec: number;
  endSec: number;
  text: string;
}

function parseTimestampToSeconds(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  const parts = normalized.split(':');
  if (parts.length === 3) {
    const [h, m, s] = parts;
    return Number(h) * 3600 + Number(m) * 60 + Number(s);
  }
  if (parts.length === 2) {
    const [m, s] = parts;
    return Number(m) * 60 + Number(s);
  }
  return 0;
}

/** Converts SubRip (.srt) subtitle text into valid WebVTT (.vtt) format preserving timestamps. */
export function convertSrtToVtt(srtContent: string): string {
  const cleaned = srtContent.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) {
    return 'WEBVTT\n\n';
  }
  if (cleaned.startsWith('WEBVTT')) {
    return `${cleaned}\n`;
  }

  const blocks = cleaned.split(/\n{2,}/);
  const convertedBlocks = blocks.map((block) => {
    const lines = block.split('\n');
    const firstIsIndex = /^\d+$/.test(lines[0]?.trim() ?? '');
    const cueLines = firstIsIndex ? lines.slice(1) : lines;
    if (cueLines.length === 0) return '';
    cueLines[0] = cueLines[0].replace(
      /(\d{2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}),(\d{3})/g,
      '$1.$2 --> $3.$4',
    );
    return cueLines.join('\n');
  });

  return `WEBVTT\n\n${convertedBlocks.filter(Boolean).join('\n\n')}\n`;
}

/** Parses WebVTT (or SRT) cues into timestamped cue objects for custom mobile/overlay rendering. */
export function parseSubtitleCues(content: string): SubtitleCue[] {
  const vtt = convertSrtToVtt(content);
  const lines = vtt.replace(/\r\n/g, '\n').split('\n');
  const cues: SubtitleCue[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]?.trim() ?? '';
    const match = line.match(
      /^(\d{1,2}:?\d{2}:\d{2}[.,]\d{3})\s*-->\s*(\d{1,2}:?\d{2}:\d{2}[.,]\d{3})/,
    );
    if (match) {
      const startSec = parseTimestampToSeconds(match[1]);
      const endSec = parseTimestampToSeconds(match[2]);
      const textLines: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== '') {
        textLines.push(lines[i].replace(/<[^>]+>/g, ''));
        i++;
      }
      const text = textLines.join('\n').trim();
      if (text && Number.isFinite(startSec) && Number.isFinite(endSec)) {
        cues.push({ startSec, endSec, text });
      }
    }
    i++;
  }

  return cues;
}
