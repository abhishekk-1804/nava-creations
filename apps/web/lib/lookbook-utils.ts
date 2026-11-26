import fs from 'node:fs';
import path from 'node:path';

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
