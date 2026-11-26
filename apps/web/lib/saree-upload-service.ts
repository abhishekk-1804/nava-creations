import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { prisma } from '@nava/db';
import { ValidationError } from '@nava/shared';

export const SAREE_UPLOAD_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const SAREE_UPLOAD_RETENTION_DAYS = 90;

export interface ProcessedImageResult {
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
  width: number | null;
  height: number | null;
}

export function resolvePrivateUploadRoot(): string {
  const configured = process.env.NAVA_PRIVATE_UPLOAD_DIR?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  const cwd = process.cwd();
  const repoRoot = fs.existsSync(path.join(cwd, 'apps', 'web'))
    ? cwd
    : path.resolve(cwd, '..', '..');
  return path.join(repoRoot, 'data', 'saree-uploads');
}

function stripJpegMetadataAndReadDims(buf: Buffer): { buffer: Buffer; width: number | null; height: number | null } {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
    throw new ValidationError('Invalid JPEG file signature.');
  }

  const out: Buffer[] = [Buffer.from([0xff, 0xd8])];
  let offset = 2;
  let width: number | null = null;
  let height: number | null = null;

  while (offset < buf.length) {
    if (buf[offset] !== 0xff) {
      throw new ValidationError('Corrupted JPEG marker structure.');
    }
    while (offset < buf.length && buf[offset] === 0xff) {
      offset++;
    }
    if (offset >= buf.length) break;

    const marker = buf[offset]!;
    offset++;

    // Start of Scan (entropy data until EOI FFD9)
    if (marker === 0xda) {
      out.push(Buffer.from([0xff, 0xda]));
      out.push(buf.subarray(offset));
      break;
    }

    // End of Image
    if (marker === 0xd9) {
      out.push(Buffer.from([0xff, 0xd9]));
      break;
    }

    // Standalone restart markers or TEM
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      out.push(Buffer.from([0xff, marker]));
      continue;
    }

    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) {
      throw new ValidationError('Invalid JPEG segment length.');
    }

    const segData = buf.subarray(offset, offset + segLen);
    offset += segLen;

    // Extract image dimensions from SOF0..SOF3
    if (marker >= 0xc0 && marker <= 0xc3 && segData.length >= 7) {
      height = segData.readUInt16BE(3);
      width = segData.readUInt16BE(5);
    }

    // Strip APP1..APP15 (EXIF / XMP / GPS) and COM comments cleanly
    if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) {
      continue;
    }

    out.push(Buffer.from([0xff, marker]));
    out.push(segData);
  }

  return {
    buffer: Buffer.concat(out),
    width,
    height,
  };
}

function stripPngMetadataAndReadDims(buf: Buffer): { buffer: Buffer; width: number | null; height: number | null } {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(sig)) {
    throw new ValidationError('Invalid PNG file signature.');
  }

  const out: Buffer[] = [sig];
  let offset = 8;
  let width: number | null = null;
  let height: number | null = null;
  const STRIP_CHUNKS = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME']);

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const totalChunkLen = 12 + length;
    if (offset + totalChunkLen > buf.length) {
      throw new ValidationError('Truncated PNG chunk.');
    }
    const chunkSlice = buf.subarray(offset, offset + totalChunkLen);
    offset += totalChunkLen;

    if (type === 'IHDR' && length >= 8) {
      width = chunkSlice.readUInt32BE(8);
      height = chunkSlice.readUInt32BE(12);
    }

    if (!STRIP_CHUNKS.has(type)) {
      out.push(chunkSlice);
    }
    if (type === 'IEND') break;
  }

  return {
    buffer: Buffer.concat(out),
    width,
    height,
  };
}

function stripWebpMetadataAndReadDims(buf: Buffer): { buffer: Buffer; width: number | null; height: number | null } {
  if (
    buf.length < 20 ||
    buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buf.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    throw new ValidationError('Invalid WebP file signature.');
  }

  const chunks: Buffer[] = [];
  let offset = 12;
  let width: number | null = null;
  let height: number | null = null;

  while (offset + 8 <= buf.length) {
    const fourcc = buf.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buf.readUInt32LE(offset + 4);
    const paddedSize = chunkSize + (chunkSize % 2);
    if (offset + 8 + paddedSize > buf.length) break;

    const fullChunk = buf.subarray(offset, offset + 8 + paddedSize);
    const payload = buf.subarray(offset + 8, offset + 8 + chunkSize);
    offset += 8 + paddedSize;

    if (fourcc === 'VP8X' && payload.length >= 10) {
      const w0 = payload[4] ?? 0;
      const w1 = payload[5] ?? 0;
      const w2 = payload[6] ?? 0;
      const h0 = payload[7] ?? 0;
      const h1 = payload[8] ?? 0;
      const h2 = payload[9] ?? 0;
      width = 1 + (w0 | (w1 << 8) | (w2 << 16));
      height = 1 + (h0 | (h1 << 8) | (h2 << 16));
    } else if (fourcc === 'VP8L' && payload.length >= 5 && payload[0] === 0x2f) {
      const bits = payload.readUInt32LE(1);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
    } else if (fourcc === 'VP8 ' && payload.length >= 10) {
      width = payload.readUInt16LE(6) & 0x3fff;
      height = payload.readUInt16LE(8) & 0x3fff;
    }

    if (fourcc === 'EXIF' || fourcc === 'XMP ') {
      continue;
    }
    chunks.push(fullChunk);
  }

  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(4 + body.length, 4);
  header.write('WEBP', 8, 'ascii');

  return {
    buffer: Buffer.concat([header, body]),
    width,
    height,
  };
}

/**
 * Validates raw file bytes by magic signature ONLY (never trusts file extensions or Content-Type headers),
 * enforces size cap, strips EXIF/XMP/comment metadata, and extracts dimensions.
 */
export function validateAndStripSareeImage(rawBuffer: Buffer): ProcessedImageResult {
  if (!rawBuffer || rawBuffer.length === 0) {
    throw new ValidationError('Uploaded file is empty.');
  }
  if (rawBuffer.length > SAREE_UPLOAD_MAX_BYTES) {
    throw new ValidationError('Image exceeds maximum allowed size of 5 MB.');
  }

  // Magic-byte inspection
  if (rawBuffer.length >= 3 && rawBuffer[0] === 0xff && rawBuffer[1] === 0xd8 && rawBuffer[2] === 0xff) {
    const clean = stripJpegMetadataAndReadDims(rawBuffer);
    return {
      buffer: clean.buffer,
      mimeType: 'image/jpeg',
      ext: 'jpg',
      width: clean.width,
      height: clean.height,
    };
  }

  if (
    rawBuffer.length >= 8 &&
    rawBuffer[0] === 0x89 &&
    rawBuffer[1] === 0x50 &&
    rawBuffer[2] === 0x4e &&
    rawBuffer[3] === 0x47 &&
    rawBuffer[4] === 0x0d &&
    rawBuffer[5] === 0x0a &&
    rawBuffer[6] === 0x1a &&
    rawBuffer[7] === 0x0a
  ) {
    const clean = stripPngMetadataAndReadDims(rawBuffer);
    return {
      buffer: clean.buffer,
      mimeType: 'image/png',
      ext: 'png',
      width: clean.width,
      height: clean.height,
    };
  }

  if (
    rawBuffer.length >= 12 &&
    rawBuffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    rawBuffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    const clean = stripWebpMetadataAndReadDims(rawBuffer);
    return {
      buffer: clean.buffer,
      mimeType: 'image/webp',
      ext: 'webp',
      width: clean.width,
      height: clean.height,
    };
  }

  throw new ValidationError('Unsupported image format. Please upload a valid JPEG, PNG, or WebP photograph.');
}

export class SareeUploadService {
  static async storePrivateImage(rawBuffer: Buffer) {
    const processed = validateAndStripSareeImage(rawBuffer);
    const id = crypto.randomUUID();
    const storageKey = `${id}.${processed.ext}`;
    const rootDir = resolvePrivateUploadRoot();
    fs.mkdirSync(rootDir, { recursive: true });
    const fullPath = path.join(rootDir, storageKey);
    fs.writeFileSync(fullPath, processed.buffer);

    const expiresAt = new Date(Date.now() + SAREE_UPLOAD_RETENTION_DAYS * 24 * 60 * 60 * 1000);

    const record = await prisma.sareeUpload.create({
      data: {
        id,
        storageKey,
        mimeType: processed.mimeType,
        sizeBytes: processed.buffer.length,
        width: processed.width,
        height: processed.height,
        expiresAt,
      },
    });

    return {
      uploadId: record.id,
      mimeType: record.mimeType,
      sizeBytes: record.sizeBytes,
      width: record.width,
      height: record.height,
      expiresAt: record.expiresAt,
    };
  }

  static async readPrivateImage(uploadId: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
    const cleanId = (uploadId || '').trim();
    if (!/^[a-f0-9-]{36}$/i.test(cleanId)) {
      return null;
    }
    const record = await prisma.sareeUpload.findUnique({ where: { id: cleanId } });
    if (!record) return null;
    if (record.expiresAt && record.expiresAt.getTime() < Date.now()) {
      return null;
    }
    if (!/^[a-f0-9-]+\.(jpg|png|webp)$/i.test(record.storageKey)) {
      return null;
    }

    const fullPath = path.join(resolvePrivateUploadRoot(), record.storageKey);
    if (!fs.existsSync(fullPath)) {
      return null;
    }
    const buffer = fs.readFileSync(fullPath);
    return { buffer, mimeType: record.mimeType };
  }

  static async purgeExpiredUploads(retentionDaysOverride?: number): Promise<number> {
    const now = new Date();
    const cutoff = retentionDaysOverride
      ? new Date(now.getTime() - retentionDaysOverride * 24 * 60 * 60 * 1000)
      : null;

    const expiredRows = await prisma.sareeUpload.findMany({
      where: cutoff
        ? { OR: [{ expiresAt: { lt: now } }, { createdAt: { lt: cutoff } }] }
        : { expiresAt: { lt: now } },
      select: { id: true, storageKey: true },
    });

    if (expiredRows.length === 0) return 0;

    const rootDir = resolvePrivateUploadRoot();
    for (const row of expiredRows) {
      if (/^[a-f0-9-]+\.(jpg|png|webp)$/i.test(row.storageKey)) {
        const fullPath = path.join(rootDir, row.storageKey);
        try {
          if (fs.existsSync(fullPath)) {
            fs.unlinkSync(fullPath);
          }
        } catch {
          // Ignore already-removed file on disk
        }
      }
    }

    const result = await prisma.sareeUpload.deleteMany({
      where: { id: { in: expiredRows.map((r) => r.id) } },
    });
    return result.count;
  }
}
