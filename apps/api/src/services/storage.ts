import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';

const ALLOWED_MIME_TYPES = new Map<string, string>([
  ['image/jpeg', '.jpg'],
  ['image/jpg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
  ['audio/webm', '.webm'],
  ['audio/mpeg', '.mp3'],
  ['audio/mp3', '.mp3'],
  ['audio/wav', '.wav'],
  ['audio/ogg', '.ogg'],
  ['audio/mp4', '.m4a'],
  ['video/mp4', '.mp4'],
  ['video/webm', '.webm'],
]);

const MAX_FILE_BYTES = 12 * 1024 * 1024; // 12 MB

export interface SavedMediaFile {
  url: string;
  filePath: string;
  mimeType: string;
  sizeBytes: number;
  base64: string;
}

export async function ensureUploadDir(): Promise<string> {
  const dir = path.resolve(env.UPLOAD_DIR);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export async function saveBase64Media(input: {
  mimeType: string;
  base64Data: string;
  filename?: string;
}): Promise<SavedMediaFile> {
  const normalizedMime = input.mimeType.toLowerCase().split(';')[0].trim();
  const ext = ALLOWED_MIME_TYPES.get(normalizedMime);
  if (!ext) {
    throw new AppError(400, `Unsupported media type: ${input.mimeType}`);
  }

  // Strip optional data URL prefix (e.g., "data:image/png;base64,...")
  const rawBase64 = input.base64Data.includes(',')
    ? input.base64Data.split(',')[1]
    : input.base64Data;

  const buffer = Buffer.from(rawBase64, 'base64');
  if (buffer.length === 0) {
    throw new AppError(400, 'Uploaded media file is empty');
  }
  if (buffer.length > MAX_FILE_BYTES) {
    throw new AppError(413, `File exceeds maximum allowed size of ${MAX_FILE_BYTES / (1024 * 1024)}MB`);
  }

  const dir = await ensureUploadDir();
  const id = crypto.randomUUID();
  const safeName = `${id}${ext}`;
  const filePath = path.join(dir, safeName);

  await fs.writeFile(filePath, buffer);

  return {
    url: `/api/uploads/${safeName}`,
    filePath,
    mimeType: normalizedMime,
    sizeBytes: buffer.length,
    base64: rawBase64,
  };
}
