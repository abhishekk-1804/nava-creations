import fs from 'node:fs';
import path from 'node:path';
import { prisma } from '@nava/db';

/**
 * Checks whether the physical Lookbook PDF file exists in the public directory.
 * Works across root repo cwd (d:\NAVA) and apps/web cwd.
 */
export function isLookbookPdfAvailable(filename = 'nava-bridal-edit-2026.pdf'): boolean {
  try {
    const cwd = process.cwd();
    const candidate1 = path.join(cwd, 'apps', 'web', 'public', filename);
    if (fs.existsSync(candidate1)) return true;
    const candidate2 = path.join(cwd, 'public', filename);
    if (fs.existsSync(candidate2)) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Async availability check that supports both versioned storage PDFs and bundled fallback.
 */
export async function isActiveLookbookAvailable(): Promise<boolean> {
  if (isLookbookPdfAvailable()) return true;
  try {
    const active = await prisma.lookbookVersion.findFirst({
      where: { isActive: true },
      select: { id: true },
    });
    return Boolean(active);
  } catch {
    return false;
  }
}
