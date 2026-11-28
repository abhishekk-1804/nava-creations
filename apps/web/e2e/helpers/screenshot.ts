import fs from 'fs';
import path from 'path';
import type { Page, PageScreenshotOptions } from '@playwright/test';

/**
 * Writes Playwright screenshots via a temp file + rename with retry to avoid
 * transient Windows file-lock (`UNKNOWN`/`EBUSY`) errors on existing PNGs.
 */
export async function saveScreenshotSafely(
  page: Page,
  filePath: string,
  options?: Omit<PageScreenshotOptions, 'path'>
): Promise<void> {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const buf = await page.screenshot(options);
  const tmpPath = `${filePath}.tmp`;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      fs.writeFileSync(tmpPath, buf);
      if (fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // ignore if locked momentarily; rename/copy will retry
        }
      }
      fs.renameSync(tmpPath, filePath);
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await page.waitForTimeout(300);
    }
  }
}
