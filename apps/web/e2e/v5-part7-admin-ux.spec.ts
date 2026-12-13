import { test, expect } from '@playwright/test';

const BASE = 'http://localhost:3000';

test.describe('NAVA V5 Part 7: Admin Back-Office UX Overhaul', () => {
  test('1. AdminShell grouped nav, global search, tabbed settings with unsaved warning & reset', async ({
    page,
  }) => {
    await page.goto(`${BASE}/admin/login`);
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });

    // Grouped nav
    await expect(page.getByTestId('admin-nav-group-sell')).toBeVisible();
    await expect(page.getByTestId('admin-nav-group-catalogue')).toBeVisible();
    await expect(page.getByTestId('admin-nav-group-marketing')).toBeVisible();
    await expect(page.getByTestId('admin-nav-group-safety')).toBeVisible();

    // Global search jumps to orders
    const search = page.getByTestId('admin-global-search');
    await expect(search).toBeVisible();
    await search.fill('NAV-8821K9M4P7X2');
    await search.press('Enter');
    await expect(page).toHaveURL(/\/admin\/orders\?q=NAV-8821K9M4P7X2/);

    // Tabbed settings + unsaved warning + reset + fixed swatch wording
    await page.goto(`${BASE}/admin/settings`);
    await expect(page.getByTestId('settings-tab-bar')).toBeVisible();
    await page.getByTestId('settings-tab-gifting').click();
    await expect(page.locator('body')).toContainText('Customer Saree Swatch Photo Retention (Days)');
    await expect(page.locator('body')).not.toContainText('Private Swatch Retention');

    await page.getByTestId('settings-tab-contact').click();
    const storeSelect = page.getByTestId('settings-store-status');
    await storeSelect.selectOption('PAUSED');
    await expect(page.getByTestId('settings-unsaved-badge')).toBeVisible();

    await page.getByTestId('settings-reset-btn').click();
    await expect(storeSelect).toHaveValue('OPEN');
  });

  test('2. Audit log human-readable sentences, filters, details, CSV export & System Health live probes', async ({
    page,
  }) => {
    await page.goto(`${BASE}/admin/login`);
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });

    await page.goto(`${BASE}/admin/audit`);
    await expect(page.getByTestId('admin-audit-table').first()).toBeVisible();
    await expect(page.getByTestId('audit-export-csv-btn').first()).toBeVisible();

    const csvRes = await page.request.get(`${BASE}/api/admin/audit?mode=admin&format=csv`);
    expect(csvRes.status()).toBe(200);
    expect(csvRes.headers()['content-type']).toContain('text/csv');

    await page.goto(`${BASE}/admin/system`);
    await expect(page.locator('body')).toContainText('Live Infrastructure Probes');
    await expect(page.locator('body')).toContainText('Connected');
    await expect(page.locator('body')).toContainText('Image Storage');
    await expect(page.locator('body')).toContainText(
      /(Cloudflare R2 \/ S3 storage|Local staging storage) \((Active|Not configured)\)/
    );
  });
});
