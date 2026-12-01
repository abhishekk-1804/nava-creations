import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { getImageStorageAdapter } from '@/lib/image-storage';

function resolveBundledFallbackPdfPath(filename = 'nava-bridal-edit-2026.pdf'): string | null {
  const cwd = process.cwd();
  const candidates = [
    path.join(cwd, 'apps', 'web', 'public', filename),
    path.join(cwd, 'public', filename),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export async function GET(request: NextRequest) {
  const downloadMode = request.nextUrl.searchParams.get('download') === '1';

  try {
    const active = await prisma.lookbookVersion
      .findFirst({
        where: { isActive: true },
        orderBy: { versionNumber: 'desc' },
      })
      .catch(() => null);

    if (active) {
      try {
        const adapter = getImageStorageAdapter();
        const bytes = await adapter.getRawObject(active.storageKey);
        if (bytes) {
          return new NextResponse(new Uint8Array(bytes), {
            status: 200,
            headers: {
              'Content-Type': 'application/pdf',
              'Content-Length': String(bytes.length),
              'Content-Disposition': `${downloadMode ? 'attachment' : 'inline'}; filename="${active.fileName}"`,
              'X-Content-Type-Options': 'nosniff',
              'Cache-Control': 'no-store, must-revalidate',
              'X-Lookbook-Version': `v${active.versionNumber}`,
            },
          });
        }
      } catch {
        // Fall through cleanly if storage is temporarily unavailable
      }
    }
  } catch {
    // Fall back to bundled lookbook if DB lookup fails
  }

  const fallbackPath = resolveBundledFallbackPdfPath();
  if (fallbackPath) {
    const bytes = await fsp.readFile(fallbackPath);
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(bytes.length),
        'Content-Disposition': `${downloadMode ? 'attachment' : 'inline'}; filename="nava-bridal-edit-2026.pdf"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store, must-revalidate',
      },
    });
  }

  return NextResponse.json({ error: 'Bridal Lookbook PDF is not available.' }, { status: 404 });
}
