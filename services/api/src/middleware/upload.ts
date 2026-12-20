import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { FLICKFUSION_LIMITS } from '@flickfusion/config';
import { env } from '../config/env.js';
import { BadRequestError } from '../lib/errors.js';

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/x-matroska',
  'video/webm',
  'video/quicktime',
  'video/x-msvideo',
  'video/3gpp',
  'application/mp4',
  'application/octet-stream',
  'binary/octet-stream',
]);

const MIME_TO_VIDEO_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'application/mp4': '.mp4',
  'video/3gpp': '.mp4',
  'video/x-matroska': '.mkv',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-msvideo': '.avi',
};

function resolveUploadedVideoExt(originalname: string, mimetype: string): string {
  const ext = path.extname(originalname).toLowerCase();
  if (FLICKFUSION_LIMITS.allowedVideoExtensions.includes(ext as '.mp4')) {
    return ext;
  }
  return MIME_TO_VIDEO_EXT[mimetype.toLowerCase()] ?? '';
}

export const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: FLICKFUSION_LIMITS.maxAvatarBytes,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!MIME_TO_EXT[file.mimetype]) {
      cb(new BadRequestError('Only JPEG, PNG, and WebP images are allowed', 'INVALID_FILE_TYPE'));
      return;
    }
    cb(null, true);
  },
});

export const mediaUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fsSync.mkdirSync(env.mediaStorageAbsPath, { recursive: true });
      cb(null, env.mediaStorageAbsPath);
    },
    filename: (_req, file, cb) => {
      const ext = resolveUploadedVideoExt(file.originalname, file.mimetype);
      if (!ext) {
        cb(
          new BadRequestError(
            'Unsupported video format. Allowed: MP4, MKV, AVI, MOV, WebM',
            'INVALID_VIDEO_FORMAT',
          ),
          '',
        );
        return;
      }
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: {
    fileSize: FLICKFUSION_LIMITS.maxMediaUploadBytes,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = resolveUploadedVideoExt(file.originalname, file.mimetype);
    const mime = (file.mimetype || '').toLowerCase();
    const validMime = !mime || ALLOWED_VIDEO_MIMES.has(mime) || mime.startsWith('video/');
    if (!ext || !validMime) {
      cb(
        new BadRequestError(
          'Unsupported video file type. Allowed: MP4, MKV, AVI, MOV, WebM',
          'INVALID_VIDEO_FORMAT',
        ),
      );
      return;
    }
    cb(null, true);
  },
});

export const subtitleUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: FLICKFUSION_LIMITS.maxSubtitleBytes,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!FLICKFUSION_LIMITS.allowedSubtitleExtensions.includes(ext as '.srt')) {
      cb(new BadRequestError('Only .srt and .vtt subtitle files are supported', 'INVALID_SUBTITLE_FORMAT'));
      return;
    }
    cb(null, true);
  },
});

function detectImageSignature(buffer: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buffer.length < 12) return null;

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export const ATTACHMENT_STORAGE_ABS = path.resolve(env.mediaStorageAbsPath, '../attachments');

async function saveValidatedImage(file: Express.Multer.File, targetDir: string): Promise<string> {
  const detectedMime = detectImageSignature(file.buffer);
  if (!detectedMime || (file.mimetype && detectedMime !== file.mimetype && !file.mimetype.startsWith('image/'))) {
    throw new BadRequestError(
      'Uploaded image file contents do not match an allowed image format',
      'INVALID_IMAGE_BYTES',
    );
  }

  await fs.mkdir(targetDir, { recursive: true });
  const ext = MIME_TO_EXT[detectedMime];
  const fileName = `${crypto.randomUUID()}${ext}`;
  const destination = path.resolve(targetDir, fileName);

  if (!destination.startsWith(targetDir + path.sep)) {
    throw new BadRequestError('Invalid storage path', 'INVALID_PATH');
  }

  await fs.writeFile(destination, file.buffer);
  return fileName;
}

export async function saveValidatedAvatar(file: Express.Multer.File): Promise<string> {
  const detectedMime = detectImageSignature(file.buffer);
  if (!detectedMime || detectedMime !== file.mimetype) {
    throw new BadRequestError(
      'Uploaded image file contents do not match an allowed image format',
      'INVALID_IMAGE_BYTES',
    );
  }
  return saveValidatedImage(file, env.avatarStorageAbsPath);
}

export async function saveValidatedAttachment(file: Express.Multer.File): Promise<string> {
  return saveValidatedImage(file, ATTACHMENT_STORAGE_ABS);
}
