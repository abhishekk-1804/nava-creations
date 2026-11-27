import crypto from 'node:crypto';
import sharp from 'sharp';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { ValidationError } from '@nava/shared';
import { isLoopbackTestDatabaseUrl } from './env-validator';

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB
export const MAX_IMAGE_MEGAPIXELS = 40_000_000; // 40 MP
const ALLOWED_SHARP_FORMATS = new Set(['jpeg', 'png', 'webp', 'avif']);

export interface ProcessedImageVariants {
  keyPrefix: string;
  fullBuffer: Buffer;
  cardBuffer: Buffer;
  thumbBuffer: Buffer;
  width: number;
  height: number;
}

export interface StoredImageResult {
  keyPrefix: string;
  url: string;
  cardUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
  adapter: 's3' | 'test-mock';
}

export interface ImageStorageStatus {
  configured: boolean;
  adapter: 's3' | 'test-mock' | 'unconfigured';
  label: string;
  endpointHost?: string;
  bucket?: string;
}

export class StorageNotConfiguredError extends Error {
  constructor(message = 'Image storage is not configured (set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, MEDIA_PUBLIC_BASE_URL).') {
    super(message);
    this.name = 'StorageNotConfiguredError';
  }
}

export interface ImageStorageAdapter {
  readonly mode: 's3' | 'test-mock';
  uploadProcessed(variants: ProcessedImageVariants): Promise<StoredImageResult>;
  deleteByKeyPrefix(keyPrefix: string): Promise<void>;
}

/**
 * Validates and processes an uploaded image using sharp:
 * - Rejects > 8 MB, SVG, animated images, > 40 MP, and unsupported formats
 * - Strips all EXIF/XMP/IPTC metadata and normalizes orientation
 * - Generates full (1600px), card (800px), and thumb (400px) WebP variants
 * - Uses random UUID object key prefixes (never predictable or user-supplied paths)
 */
export async function processAndValidateImage(
  buffer: Buffer,
  mimeType?: string
): Promise<ProcessedImageVariants> {
  if (!buffer || buffer.length === 0) {
    throw new ValidationError('Image file is empty.');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new ValidationError(`Image exceeds maximum allowed size of 8 MB (${(buffer.length / (1024 * 1024)).toFixed(2)} MB).`);
  }

  if (mimeType && mimeType.toLowerCase().includes('svg')) {
    throw new ValidationError('SVG images are not allowed for product photos.');
  }

  const headUtf8 = buffer.subarray(0, 512).toString('utf8').trimStart().toLowerCase();
  if (headUtf8.startsWith('<svg') || (headUtf8.startsWith('<?xml') && headUtf8.includes('<svg'))) {
    throw new ValidationError('SVG images are not allowed for product photos.');
  }

  let meta: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try {
    meta = await sharp(buffer, { limitInputPixels: MAX_IMAGE_MEGAPIXELS + 1 }).metadata();
  } catch {
    throw new ValidationError('Invalid or corrupted image file.');
  }

  if (!meta.format || !ALLOWED_SHARP_FORMATS.has(meta.format)) {
    throw new ValidationError(`Unsupported image format "${meta.format || 'unknown'}". Allowed: JPEG, PNG, WebP, AVIF.`);
  }

  if ((meta.pages ?? 1) > 1) {
    throw new ValidationError('Animated images are not allowed for product photos.');
  }

  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width <= 0 || height <= 0) {
    throw new ValidationError('Could not determine image dimensions.');
  }
  if (width * height > MAX_IMAGE_MEGAPIXELS) {
    throw new ValidationError(`Image resolution (${width}x${height}) exceeds 40 megapixels limit.`);
  }

  // .rotate() applies EXIF orientation and sharp strips EXIF metadata by default
  const basePipeline = () => sharp(buffer, { limitInputPixels: MAX_IMAGE_MEGAPIXELS }).rotate();

  const [fullResult, cardBuffer, thumbBuffer] = await Promise.all([
    basePipeline()
      .resize({ width: 1600, withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer({ resolveWithObject: true }),
    basePipeline()
      .resize({ width: 800, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer(),
    basePipeline()
      .resize({ width: 400, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer(),
  ]);

  const keyPrefix = `products/${crypto.randomUUID()}`;

  return {
    keyPrefix,
    fullBuffer: fullResult.data,
    cardBuffer,
    thumbBuffer,
    width: fullResult.info.width,
    height: fullResult.info.height,
  };
}

class S3ImageStorageAdapter implements ImageStorageAdapter {
  readonly mode = 's3' as const;
  private client: S3Client;
  private bucket: string;
  private publicBaseUrl: string;

  constructor(config: {
    endpoint: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    publicBaseUrl: string;
    region?: string;
  }) {
    this.bucket = config.bucket;
    this.publicBaseUrl = config.publicBaseUrl.replace(/\/+$/, '');
    this.client = new S3Client({
      region: config.region || 'auto',
      endpoint: config.endpoint,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      forcePathStyle: true,
    });
  }

  async uploadProcessed(variants: ProcessedImageVariants): Promise<StoredImageResult> {
    const keys = {
      full: `${variants.keyPrefix}-full.webp`,
      card: `${variants.keyPrefix}-card.webp`,
      thumb: `${variants.keyPrefix}-thumb.webp`,
    };

    await Promise.all([
      this.putObject(keys.full, variants.fullBuffer),
      this.putObject(keys.card, variants.cardBuffer),
      this.putObject(keys.thumb, variants.thumbBuffer),
    ]);

    return {
      keyPrefix: variants.keyPrefix,
      url: `${this.publicBaseUrl}/${keys.full}`,
      cardUrl: `${this.publicBaseUrl}/${keys.card}`,
      thumbUrl: `${this.publicBaseUrl}/${keys.thumb}`,
      width: variants.width,
      height: variants.height,
      adapter: 's3',
    };
  }

  async deleteByKeyPrefix(keyPrefix: string): Promise<void> {
    if (!keyPrefix || !keyPrefix.startsWith('products/')) return;
    const suffixes = ['full', 'card', 'thumb'];
    await Promise.all(
      suffixes.map((s) =>
        this.client
          .send(
            new DeleteObjectCommand({
              Bucket: this.bucket,
              Key: `${keyPrefix}-${s}.webp`,
            })
          )
          .catch(() => undefined)
      )
    );
  }

  private async putObject(key: string, body: Buffer): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      })
    );
  }
}

const globalForMockMedia = globalThis as unknown as {
  __nava_test_mock_media__?: Map<string, Buffer>;
};

function isExplicitIsolatedTestGate(): boolean {
  return (
    process.env.APP_ENV === 'test' &&
    isLoopbackTestDatabaseUrl(process.env.DATABASE_URL) &&
    process.env.NODE_ENV !== 'development'
  );
}

class TestMockImageStorageAdapter implements ImageStorageAdapter {
  readonly mode = 'test-mock' as const;

  constructor() {
    if (!isExplicitIsolatedTestGate()) {
      throw new StorageNotConfiguredError('Mock image storage is forbidden outside the isolated test gate.');
    }
    if (!globalForMockMedia.__nava_test_mock_media__) {
      globalForMockMedia.__nava_test_mock_media__ = new Map();
    }
  }

  async uploadProcessed(variants: ProcessedImageVariants): Promise<StoredImageResult> {
    const store = globalForMockMedia.__nava_test_mock_media__!;
    store.set(`${variants.keyPrefix}-full.webp`, variants.fullBuffer);
    store.set(`${variants.keyPrefix}-card.webp`, variants.cardBuffer);
    store.set(`${variants.keyPrefix}-thumb.webp`, variants.thumbBuffer);

    const base = 'https://media.test-gate.navacreations.local';
    return {
      keyPrefix: variants.keyPrefix,
      url: `${base}/${variants.keyPrefix}-full.webp`,
      cardUrl: `${base}/${variants.keyPrefix}-card.webp`,
      thumbUrl: `${base}/${variants.keyPrefix}-thumb.webp`,
      width: variants.width,
      height: variants.height,
      adapter: 'test-mock',
    };
  }

  async deleteByKeyPrefix(keyPrefix: string): Promise<void> {
    const store = globalForMockMedia.__nava_test_mock_media__;
    if (!store || !keyPrefix) return;
    store.delete(`${keyPrefix}-full.webp`);
    store.delete(`${keyPrefix}-card.webp`);
    store.delete(`${keyPrefix}-thumb.webp`);
  }
}

export function getS3Config(env: Record<string, string | undefined> = process.env) {
  const endpoint = env.S3_ENDPOINT?.trim();
  const bucket = env.S3_BUCKET?.trim();
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim();
  const publicBaseUrl = env.MEDIA_PUBLIC_BASE_URL?.trim();
  const region = env.S3_REGION?.trim() || 'auto';

  if (endpoint && bucket && accessKeyId && secretAccessKey && publicBaseUrl) {
    return { endpoint, bucket, accessKeyId, secretAccessKey, publicBaseUrl, region };
  }
  return null;
}

export function getImageStorageStatus(): ImageStorageStatus {
  const s3 = getS3Config();
  if (s3) {
    let endpointHost = s3.endpoint;
    try {
      endpointHost = new URL(s3.endpoint).host;
    } catch {
      // keep raw
    }
    return {
      configured: true,
      adapter: 's3',
      label: `Cloudflare R2 / S3 Active (${endpointHost} / ${s3.bucket})`,
      endpointHost,
      bucket: s3.bucket,
    };
  }

  if (isExplicitIsolatedTestGate() && process.env.ALLOW_TEST_MOCK_STORAGE === 'true') {
    return {
      configured: true,
      adapter: 'test-mock',
      label: 'Isolated Test-Gate Mock Storage Active (nava_gateb_test)',
    };
  }

  return {
    configured: false,
    adapter: 'unconfigured',
    label: 'Not configured',
  };
}

export function getImageStorageAdapter(): ImageStorageAdapter {
  const s3 = getS3Config();
  if (s3) {
    return new S3ImageStorageAdapter(s3);
  }

  if (isExplicitIsolatedTestGate() && process.env.ALLOW_TEST_MOCK_STORAGE === 'true') {
    return new TestMockImageStorageAdapter();
  }

  throw new StorageNotConfiguredError();
}
