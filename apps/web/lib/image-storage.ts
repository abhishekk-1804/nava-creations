import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { ValidationError } from '@nava/shared';
import { isIsolatedTestGate } from './env-validator';

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB
export const MAX_IMAGE_MEGAPIXELS = 40_000_000; // 40 MP
export const MAX_LOOKBOOK_PDF_BYTES = 15 * 1024 * 1024; // 15 MB
const ALLOWED_SHARP_FORMATS = new Set(['jpeg', 'png', 'webp', 'avif']);

export type StorageErrorCode =
  | 'STORAGE_NOT_CONFIGURED'
  | 'CREDENTIALS_REJECTED'
  | 'BUCKET_NOT_FOUND'
  | 'STORAGE_NETWORK_FAILURE'
  | 'UPLOAD_TIMEOUT'
  | 'PERMISSION_DENIED'
  | 'IMAGE_PROCESSING_FAILURE';

export class StorageOperationError extends Error {
  readonly code: StorageErrorCode;
  readonly httpStatus: number;

  constructor(code: StorageErrorCode, message: string, httpStatus = 502) {
    super(message);
    this.name = 'StorageOperationError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export class StorageNotConfiguredError extends Error {
  readonly code = 'STORAGE_NOT_CONFIGURED' as const;
  constructor(
    message = 'Storage not configured. Set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, and MEDIA_PUBLIC_BASE_URL for production media storage.'
  ) {
    super(message);
    this.name = 'StorageNotConfiguredError';
  }
}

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
  adapter: 's3' | 'local-dev';
}

export interface StoredRawObjectResult {
  storageKey: string;
  url: string;
  sizeBytes: number;
  sha256: string;
  adapter: 's3' | 'local-dev';
}

export interface ImageStorageStatus {
  configured: boolean;
  adapter: 's3' | 'local-dev' | 'unconfigured';
  label: string;
  endpointHost?: string;
  bucket?: string;
}

export interface ImageStorageAdapter {
  readonly mode: 's3' | 'local-dev';
  uploadProcessed(variants: ProcessedImageVariants): Promise<StoredImageResult>;
  deleteByKeyPrefix(keyPrefix: string): Promise<void>;
  putRawObject(
    key: string,
    body: Buffer,
    contentType: string,
    cacheControl?: string
  ): Promise<StoredRawObjectResult>;
  getRawObject(key: string): Promise<Buffer | null>;
  deleteRawObject(key: string): Promise<void>;
}

/**
 * Resolves the gitignored `.local-media` root directory outside `public/`,
 * working consistently regardless of whether `cwd` is repo root or `apps/web`.
 */
export function resolveLocalMediaRoot(): string {
  const cwd = process.cwd();
  const baseName = path.basename(cwd).toLowerCase();
  const parentName = path.basename(path.dirname(cwd)).toLowerCase();
  if (baseName === 'web' && parentName === 'apps') {
    return path.resolve(cwd, '..', '..', '.local-media');
  }
  return path.resolve(cwd, '.local-media');
}

const ALLOWED_PUBLIC_MEDIA_PREFIXES = ['products/', 'lookbook/'];
const ALLOWED_LOCAL_PROBE_PREFIXES = ['products/', 'lookbook/', 'health-checks/'];

/**
 * Validates and resolves a relative object key inside `.local-media/` with strict path-traversal protection.
 */
export function safeResolveLocalMediaPath(
  relativeKey: string,
  options?: { allowProbePrefix?: boolean }
): string {
  if (!relativeKey || typeof relativeKey !== 'string') {
    throw new ValidationError('Invalid media path.');
  }
  if (relativeKey.includes('\0') || relativeKey.includes('\\')) {
    throw new ValidationError('Invalid characters in media path.');
  }
  const normalized = relativeKey.replace(/^\/+/, '');
  if (!normalized || normalized.startsWith('/') || normalized.includes('..')) {
    throw new ValidationError('Path traversal is not permitted.');
  }
  const segments = normalized.split('/');
  if (segments.some((s) => !s || s === '.' || s === '..' || !/^[a-zA-Z0-9._-]+$/.test(s))) {
    throw new ValidationError('Invalid media path segment.');
  }
  const prefixes = options?.allowProbePrefix
    ? ALLOWED_LOCAL_PROBE_PREFIXES
    : ALLOWED_PUBLIC_MEDIA_PREFIXES;
  if (!prefixes.some((p) => normalized.startsWith(p))) {
    throw new ValidationError('Unsupported media path prefix.');
  }
  const rootDir = resolveLocalMediaRoot();
  const targetPath = path.resolve(rootDir, ...segments);
  const rootWithSep = rootDir.endsWith(path.sep) ? rootDir : `${rootDir}${path.sep}`;
  if (!targetPath.startsWith(rootWithSep)) {
    throw new ValidationError('Media path escapes storage root.');
  }
  return targetPath;
}

/**
 * Maps raw AWS SDK / network / sharp errors to safe, actionable StorageOperationError messages
 * without leaking credentials or secrets.
 */
export function mapStorageError(err: unknown, contextLabel = 'storage operation'): StorageOperationError {
  if (err instanceof StorageOperationError) return err;
  if (err instanceof StorageNotConfiguredError) {
    return new StorageOperationError('STORAGE_NOT_CONFIGURED', 'Storage not configured.', 503);
  }
  const e = err as {
    name?: string;
    Code?: string;
    code?: string;
    message?: string;
    $metadata?: { httpStatusCode?: number };
  };
  const code = String(e?.Code || e?.code || e?.name || '').toLowerCase();
  const status = e?.$metadata?.httpStatusCode;
  const msg = String(e?.message || '').toLowerCase();

  if (code.includes('timeout') || code === 'etimedout' || msg.includes('timeout') || msg.includes('aborted')) {
    return new StorageOperationError('UPLOAD_TIMEOUT', 'Upload timeout while communicating with media storage.', 504);
  }
  if (code.includes('nosuchbucket') || (status === 404 && msg.includes('bucket'))) {
    return new StorageOperationError('BUCKET_NOT_FOUND', 'Bucket not found in configured media storage.', 502);
  }
  if (
    code.includes('invalidaccesskeyid') ||
    code.includes('signaturedoesnotmatch') ||
    code.includes('invalidtoken') ||
    status === 401
  ) {
    return new StorageOperationError('CREDENTIALS_REJECTED', 'Credentials rejected by media storage provider.', 502);
  }
  if (code.includes('accessdenied') || status === 403 || code === 'eacces' || code === 'eperm') {
    return new StorageOperationError('PERMISSION_DENIED', 'Permission denied by media storage provider.', 403);
  }
  if (
    code === 'enotfound' ||
    code === 'econnrefused' ||
    code === 'econnreset' ||
    code === 'ehostunreach' ||
    code.includes('networking') ||
    msg.includes('fetch failed') ||
    msg.includes('socket hang up')
  ) {
    return new StorageOperationError('STORAGE_NETWORK_FAILURE', 'Storage network failure while reaching media storage.', 502);
  }

  console.error(`[MEDIA STORAGE ERROR] (${contextLabel})`, {
    errorName: e?.name || 'Error',
    status,
    code: e?.Code || e?.code || undefined,
  });
  return new StorageOperationError(
    'STORAGE_NETWORK_FAILURE',
    `Storage network failure during ${contextLabel}. Please try again or check System Health.`,
    502
  );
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
    throw new ValidationError(
      `File too large: image exceeds maximum allowed size of 8 MB (${(buffer.length / (1024 * 1024)).toFixed(2)} MB).`
    );
  }

  if (mimeType && mimeType.toLowerCase().includes('svg')) {
    throw new ValidationError('Unsupported file type: SVG images are not allowed for product photos.');
  }

  const headUtf8 = buffer.subarray(0, 512).toString('utf8').trimStart().toLowerCase();
  if (headUtf8.startsWith('<svg') || (headUtf8.startsWith('<?xml') && headUtf8.includes('<svg'))) {
    throw new ValidationError('Unsupported file type: SVG images are not allowed for product photos.');
  }

  let meta: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try {
    meta = await sharp(buffer, { limitInputPixels: MAX_IMAGE_MEGAPIXELS + 1 }).metadata();
  } catch {
    throw new ValidationError('Unsupported file type or corrupted image file.');
  }

  if (!meta.format || !ALLOWED_SHARP_FORMATS.has(meta.format)) {
    throw new ValidationError(
      `Unsupported file type "${meta.format || 'unknown'}". Allowed: JPEG, PNG, WebP, AVIF.`
    );
  }

  if ((meta.pages ?? 1) > 1) {
    throw new ValidationError('Unsupported file type: animated images are not allowed for product photos.');
  }

  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width <= 0 || height <= 0) {
    throw new ValidationError('Image-processing failure: could not determine image dimensions.');
  }
  if (width * height > MAX_IMAGE_MEGAPIXELS) {
    throw new ValidationError(
      `File too large: image resolution (${width}x${height}) exceeds 40 megapixels limit.`
    );
  }

  try {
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
  } catch (err) {
    console.error('[SHARP IMAGE PROCESSING ERROR]', {
      errorName: err instanceof Error ? err.name : 'Error',
    });
    throw new StorageOperationError(
      'IMAGE_PROCESSING_FAILURE',
      'Image-processing failure: unable to encode image variants. Please try another JPEG or PNG file.',
      422
    );
  }
}

/**
 * Validates a Bridal Lookbook PDF buffer using actual file bytes (not extension alone):
 * - Max 15 MB
 * - Must begin with `%PDF-` signature
 * - Rejects HTML/SVG/script polyglots and verifies basic PDF trailer marker (`%%EOF`)
 */
export function validateAndPrepareLookbookPdf(
  buffer: Buffer,
  originalFileName?: string
): {
  storageKey: string;
  cleanFileName: string;
  sizeBytes: number;
  sha256: string;
} {
  if (!buffer || buffer.length === 0) {
    throw new ValidationError('PDF file is empty.');
  }
  if (buffer.length > MAX_LOOKBOOK_PDF_BYTES) {
    throw new ValidationError(
      `File too large: PDF exceeds the 15 MB limit (${(buffer.length / (1024 * 1024)).toFixed(2)} MB).`
    );
  }
  const headAscii = buffer.subarray(0, 5).toString('ascii');
  if (headAscii !== '%PDF-') {
    throw new ValidationError(
      'Unsupported file type: uploaded file does not contain a valid %PDF- file header.'
    );
  }
  const tailSlice = buffer.subarray(Math.max(0, buffer.length - 4096)).toString('latin1');
  if (!tailSlice.includes('%%EOF') && !buffer.subarray(0, 1024).toString('latin1').includes('obj')) {
    throw new ValidationError(
      'Corrupted or incomplete PDF document: missing PDF trailer/object structure.'
    );
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const rawBase = path.basename(originalFileName || 'nava-bridal-edit-2026.pdf').replace(/[^a-zA-Z0-9._-]/g, '-');
  const cleanFileName = rawBase.toLowerCase().endsWith('.pdf') ? rawBase : `${rawBase}.pdf`;
  const storageKey = `lookbook/${crypto.randomUUID()}.pdf`;

  return {
    storageKey,
    cleanFileName,
    sizeBytes: buffer.length,
    sha256,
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

    try {
      await Promise.all([
        this.putObject(keys.full, variants.fullBuffer, 'image/webp', 'public, max-age=31536000, immutable'),
        this.putObject(keys.card, variants.cardBuffer, 'image/webp', 'public, max-age=31536000, immutable'),
        this.putObject(keys.thumb, variants.thumbBuffer, 'image/webp', 'public, max-age=31536000, immutable'),
      ]);
    } catch (err) {
      throw mapStorageError(err, 'R2/S3 image upload');
    }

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

  async putRawObject(
    key: string,
    body: Buffer,
    contentType: string,
    cacheControl = 'public, max-age=300'
  ): Promise<StoredRawObjectResult> {
    try {
      await this.putObject(key, body, contentType, cacheControl);
      return {
        storageKey: key,
        url: `${this.publicBaseUrl}/${key}`,
        sizeBytes: body.length,
        sha256: crypto.createHash('sha256').update(body).digest('hex'),
        adapter: 's3',
      };
    } catch (err) {
      throw mapStorageError(err, 'R2/S3 object upload');
    }
  }

  async getRawObject(key: string): Promise<Buffer | null> {
    try {
      const res = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
        })
      );
      if (!res.Body) return null;
      const bytes = await res.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch (err: unknown) {
      const code = String((err as { Code?: string; name?: string })?.Code || (err as { name?: string })?.name || '').toLowerCase();
      if (code.includes('nosuchkey') || code.includes('notfound')) {
        return null;
      }
      throw mapStorageError(err, 'R2/S3 object read');
    }
  }

  async deleteRawObject(key: string): Promise<void> {
    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: key,
        })
      );
    } catch (err) {
      throw mapStorageError(err, 'R2/S3 object delete');
    }
  }

  private async putObject(
    key: string,
    body: Buffer,
    contentType: string,
    cacheControl: string
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: cacheControl,
      })
    );
  }
}

export function isLocalDevOrIsolatedTestAllowed(): boolean {
  if (process.env.NODE_ENV !== 'production') {
    return true;
  }
  return isIsolatedTestGate() && process.env.ALLOW_TEST_MOCK_STORAGE === 'true';
}

class LocalFilesystemMediaAdapter implements ImageStorageAdapter {
  readonly mode = 'local-dev' as const;

  constructor() {
    if (!isLocalDevOrIsolatedTestAllowed()) {
      throw new StorageNotConfiguredError(
        'Local media storage is strictly forbidden in production deployments.'
      );
    }
  }

  async uploadProcessed(variants: ProcessedImageVariants): Promise<StoredImageResult> {
    const keys = {
      full: `${variants.keyPrefix}-full.webp`,
      card: `${variants.keyPrefix}-card.webp`,
      thumb: `${variants.keyPrefix}-thumb.webp`,
    };

    try {
      await Promise.all([
        this.writeKey(keys.full, variants.fullBuffer),
        this.writeKey(keys.card, variants.cardBuffer),
        this.writeKey(keys.thumb, variants.thumbBuffer),
      ]);
    } catch (err) {
      throw mapStorageError(err, 'local media write');
    }

    return {
      keyPrefix: variants.keyPrefix,
      url: `/api/media/${keys.full}`,
      cardUrl: `/api/media/${keys.card}`,
      thumbUrl: `/api/media/${keys.thumb}`,
      width: variants.width,
      height: variants.height,
      adapter: 'local-dev',
    };
  }

  async deleteByKeyPrefix(keyPrefix: string): Promise<void> {
    if (!keyPrefix || !keyPrefix.startsWith('products/')) return;
    await Promise.all(
      ['full', 'card', 'thumb'].map((s) =>
        this.deleteRawObject(`${keyPrefix}-${s}.webp`).catch(() => undefined)
      )
    );
  }

  async putRawObject(
    key: string,
    body: Buffer,
    _contentType: string,
    _cacheControl?: string
  ): Promise<StoredRawObjectResult> {
    await this.writeKey(key, body, true);
    return {
      storageKey: key,
      url: `/api/media/${key}`,
      sizeBytes: body.length,
      sha256: crypto.createHash('sha256').update(body).digest('hex'),
      adapter: 'local-dev',
    };
  }

  async getRawObject(key: string): Promise<Buffer | null> {
    const target = safeResolveLocalMediaPath(key, { allowProbePrefix: true });
    if (!fs.existsSync(target)) return null;
    return fsp.readFile(target);
  }

  async deleteRawObject(key: string): Promise<void> {
    const target = safeResolveLocalMediaPath(key, { allowProbePrefix: true });
    if (fs.existsSync(target)) {
      await fsp.unlink(target);
    }
  }

  private async writeKey(key: string, body: Buffer, allowProbePrefix = false): Promise<void> {
    const target = safeResolveLocalMediaPath(key, { allowProbePrefix });
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, body);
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

  if (isLocalDevOrIsolatedTestAllowed()) {
    return {
      configured: true,
      adapter: 'local-dev',
      label: isIsolatedTestGate()
        ? 'Local Development/Test Storage Active (.local-media/ on nava_gateb_test)'
        : 'Local Development Storage Active (.local-media/)',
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

  if (isLocalDevOrIsolatedTestAllowed()) {
    return new LocalFilesystemMediaAdapter();
  }

  throw new StorageNotConfiguredError();
}

export interface StorageHealthProbeResult {
  success: boolean;
  target: string;
  adapter: 's3-test-bucket' | 'local-dev';
  steps: Array<{
    step: 'write' | 'read_verify' | 'delete' | 'confirm_deleted';
    passed: boolean;
    detail: string;
  }>;
  storageStatus: ImageStorageStatus;
  testedAt: string;
}

/**
 * Audited non-destructive/isolated storage connection probe for SUPER_ADMIN diagnostics.
 * Refuses to write/delete against a real production bucket unless a dedicated `S3_TEST_BUCKET` is configured.
 */
export async function runStorageHealthProbe(): Promise<StorageHealthProbeResult> {
  const storageStatus = getImageStorageStatus();
  const s3 = getS3Config();
  const testBucket = process.env.S3_TEST_BUCKET?.trim();
  const isRealProd = process.env.NODE_ENV === 'production' && !isIsolatedTestGate();
  const probeKey = `health-checks/probe-${crypto.randomUUID()}.txt`;
  const payloadText = `NAVA-STORAGE-PROBE-${crypto.randomUUID()}-${Date.now()}`;
  const payloadBuf = Buffer.from(payloadText, 'utf8');

  let adapter: ImageStorageAdapter;
  let targetLabel: string;
  let adapterKind: 's3-test-bucket' | 'local-dev';

  if (testBucket && s3 && testBucket !== s3.bucket) {
    adapter = new S3ImageStorageAdapter({ ...s3, bucket: testBucket });
    targetLabel = `S3 Test Bucket (${testBucket})`;
    adapterKind = 's3-test-bucket';
  } else if (!isRealProd && isLocalDevOrIsolatedTestAllowed()) {
    adapter = new LocalFilesystemMediaAdapter();
    targetLabel = 'Isolated Local Staging (.local-media/health-checks)';
    adapterKind = 'local-dev';
  } else {
    throw new StorageOperationError(
      'STORAGE_NOT_CONFIGURED',
      'Set a dedicated non-production S3_TEST_BUCKET (different from S3_BUCKET) before running write/delete storage probes in production.',
      422
    );
  }

  const steps: StorageHealthProbeResult['steps'] = [];

  await adapter.putRawObject(probeKey, payloadBuf, 'text/plain; charset=utf-8', 'no-store');
  steps.push({
    step: 'write',
    passed: true,
    detail: `Wrote ${payloadBuf.length} bytes to ${probeKey}.`,
  });

  const readBack = await adapter.getRawObject(probeKey);
  const matched = Boolean(readBack && Buffer.compare(readBack, payloadBuf) === 0);
  if (!matched) {
    await adapter.deleteRawObject(probeKey).catch(() => {});
    throw new StorageOperationError(
      'STORAGE_NETWORK_FAILURE',
      'Storage read-back verification failed: payload did not match.',
      502
    );
  }
  steps.push({
    step: 'read_verify',
    passed: true,
    detail: 'Read back temporary object and verified byte-for-byte match.',
  });

  await adapter.deleteRawObject(probeKey);
  steps.push({
    step: 'delete',
    passed: true,
    detail: `Deleted temporary object ${probeKey}.`,
  });

  const afterDelete = await adapter.getRawObject(probeKey);
  if (afterDelete !== null) {
    throw new StorageOperationError(
      'STORAGE_NETWORK_FAILURE',
      'Temporary probe object still exists after deletion.',
      502
    );
  }
  steps.push({
    step: 'confirm_deleted',
    passed: true,
    detail: 'Verified temporary object is absent after deletion.',
  });

  return {
    success: true,
    target: targetLabel,
    adapter: adapterKind,
    steps,
    storageStatus,
    testedAt: new Date().toISOString(),
  };
}
