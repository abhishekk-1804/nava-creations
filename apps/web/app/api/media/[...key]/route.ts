import fsp from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { ValidationError } from '@nava/shared';
import {
  isLocalDevOrIsolatedTestAllowed,
  safeResolveLocalMediaPath,
} from '@/lib/image-storage';

const MIME_BY_EXT: Record<string, string> = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.avif': 'image/avif',
  '.pdf': 'application/pdf',
};

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ key: string[] }> }
) {
  if (!isLocalDevOrIsolatedTestAllowed()) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  try {
    const { key } = await params;
    if (!Array.isArray(key) || key.length === 0) {
      return NextResponse.json({ error: 'Invalid media path.' }, { status: 400 });
    }

    const rawSegments = key.map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        throw new ValidationError('Invalid URL encoding in media path.');
      }
    });
    const relativeKey = rawSegments.join('/');
    // Public media route strictly excludes internal health-checks/ probe files
    const targetPath = safeResolveLocalMediaPath(relativeKey, { allowProbePrefix: false });
    const ext = path.extname(targetPath).toLowerCase();
    const contentType = MIME_BY_EXT[ext];
    if (!contentType) {
      return NextResponse.json({ error: 'Unsupported media file type.' }, { status: 400 });
    }

    const fileBuffer = await fsp.readFile(targetPath).catch(() => null);
    if (!fileBuffer) {
      return NextResponse.json({ error: 'Media object not found.' }, { status: 404 });
    }

    const isPdf = ext === '.pdf';
    return new NextResponse(new Uint8Array(fileBuffer), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(fileBuffer.length),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': isPdf
          ? 'no-store, must-revalidate'
          : 'public, max-age=31536000, immutable',
        ...(isPdf ? { 'Content-Disposition': `inline; filename="${path.basename(targetPath)}"` } : {}),
      },
    });
  } catch (err) {
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
}
