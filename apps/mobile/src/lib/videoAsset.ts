const ALLOWED_VIDEO_EXTS = ['.mp4', '.mkv', '.avi', '.mov', '.webm'] as const;

const MIME_TO_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'application/mp4': '.mp4',
  'video/3gpp': '.mp4',
  'video/quicktime': '.mov',
  'video/x-matroska': '.mkv',
  'video/webm': '.webm',
  'video/x-msvideo': '.avi',
};

const EXT_TO_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.avi': 'video/x-msvideo',
};

function extractAllowedExt(value: string | null | undefined): string | null {
  if (!value) return null;
  const clean = value.split('?')[0] ?? value;
  const match = clean.match(/(\.[a-z0-9]+)$/i);
  if (!match) return null;
  const ext = match[1].toLowerCase();
  return ALLOWED_VIDEO_EXTS.includes(ext as (typeof ALLOWED_VIDEO_EXTS)[number]) ? ext : null;
}

export interface NormalizedMobileVideoAsset {
  uri: string;
  name: string;
  type: string;
}

/** Ensures Android/iOS picked video assets always include an allowed extension and valid MIME type. */
export function normalizeMobileVideoAsset(input: {
  uri: string;
  name?: string | null;
  mimeType?: string | null;
}): NormalizedMobileVideoAsset {
  const rawName = (input.name ?? '').trim() || `mobile-video-${Date.now()}`;
  const rawMime = (input.mimeType ?? '').trim().toLowerCase();

  const ext =
    extractAllowedExt(rawName) ??
    extractAllowedExt(input.uri) ??
    MIME_TO_EXT[rawMime] ??
    '.mp4';

  const hasAllowedExt = Boolean(extractAllowedExt(rawName));
  const safeBase = rawName.replace(/[\\/:*?"<>|]/g, '_');
  const name = hasAllowedExt ? safeBase : `${safeBase}${ext}`;
  const type = rawMime && rawMime !== 'application/octet-stream' ? rawMime : (EXT_TO_MIME[ext] ?? 'video/mp4');

  return { uri: input.uri, name, type };
}
