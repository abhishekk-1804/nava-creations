import { NextRequest, NextResponse } from 'next/server';
import { ValidationError } from '@nava/shared';
import { SareeUploadService, SAREE_UPLOAD_MAX_BYTES } from '@/lib/saree-upload-service';
import { MemoryRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';

const sareeUploadLimiter = new MemoryRateLimiter();

export async function POST(request: NextRequest) {
  try {
    const { clientIp } = resolveClientIp(request);
    const rate = sareeUploadLimiter.check(`saree-upload:${clientIp}`, 15, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many uploads. Please wait a few minutes or message us on WhatsApp.' },
        { status: 429, headers: { 'Retry-After': String(rate.resetInSeconds) } }
      );
    }
    sareeUploadLimiter.recordFailure(`saree-upload:${clientIp}`, 15 * 60 * 1000);

    const formData = await request.formData();
    const file = formData.get('file');
    if (!file || typeof (file as Blob).arrayBuffer !== 'function') {
      return NextResponse.json({ error: 'Please select a JPEG, PNG, or WebP saree photo.' }, { status: 400 });
    }

    const blob = file as Blob;
    if (blob.size > SAREE_UPLOAD_MAX_BYTES) {
      return NextResponse.json({ error: 'Photo exceeds maximum allowed size of 5 MB.' }, { status: 413 });
    }

    const arrayBuffer = await blob.arrayBuffer();
    const result = await SareeUploadService.storePrivateImage(Buffer.from(arrayBuffer));

    return NextResponse.json(
      {
        success: true,
        uploadId: result.uploadId,
        mimeType: result.mimeType,
        sizeBytes: result.sizeBytes,
        width: result.width,
        height: result.height,
        expiresAt: result.expiresAt,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    const message = err instanceof Error ? err.message : 'Failed to upload saree photograph.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
