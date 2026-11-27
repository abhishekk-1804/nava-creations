import { test, expect } from '@playwright/test';
import { execSync } from 'node:child_process';
import path from 'node:path';

const BASE = 'http://localhost:3000';
const ROOT = path.resolve(__dirname, '../../..');

test.describe('NAVA V5 Part 8: Go-Live Readiness & Data Hygiene', () => {
  test('1. /admin/readiness renders score, checks, and top recommended fixes', async ({ page }) => {
    await page.goto(`${BASE}/admin/login`);
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });

    await page.goto(`${BASE}/admin/readiness`);
    await expect(page.getByTestId('admin-readiness-page').first()).toBeVisible();
    await expect(page.getByTestId('readiness-score-badge').first()).toBeVisible();
    await expect(page.locator('body')).toContainText('Go-Live Readiness Checklist');
    await expect(page.locator('body')).toContainText('PostgreSQL Database Connectivity');
  });

  test('2. scripts/list-test-data.js runs read-only and returns structured summary', async () => {
    const out = execSync('node scripts/list-test-data.js', { cwd: ROOT, encoding: 'utf8' });
    const parsed = JSON.parse(out);
    expect(parsed.readOnly).toBe(true);
    expect(typeof parsed.summary.trialProductsCount).toBe('number');
    expect(typeof parsed.summary.testUsersCount).toBe('number');
  });

  test('3. Content update/restore rejects or strips <img src=x onerror=alert(1)> payload', async ({
    page,
  }) => {
    await page.goto(`${BASE}/admin/login`);
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });

    const xssPayload = '<img src=x onerror=alert(1)>';
    const patchRes = await page.request.patch(`${BASE}/api/admin/content`, {
      data: { announcementText: xssPayload },
    });

    if (patchRes.status() === 200) {
      const json = await patchRes.json();
      expect(String(json.settings?.announcementText || '')).not.toContain('<img');
      expect(String(json.settings?.announcementText || '')).not.toContain('onerror=');
      // Restore default
      await page.request.post(`${BASE}/api/admin/content`, {
        data: { action: 'resetField', field: 'announcementText' },
      });
    } else {
      expect(patchRes.status()).toBe(422);
    }
  });
});
