import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';

test.describe('NAVA V3 Section 4 — Lookbook PDF, Static Trust Pillars & Contact Page Polish', () => {
  const suiteStart = new Date();

  test.afterAll(async () => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) return;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    try {
      const created = await prisma.enquiry.findMany({
        where: {
          createdAt: { gte: suiteStart },
          enquiryNumber: { not: 'ENQ-2026-1001' },
          name: { startsWith: 'Burst Patron ' },
        },
        select: { id: true, enquiryNumber: true },
      });
      if (created.length > 0) {
        const nums = created.map((e) => e.enquiryNumber);
        await prisma.notificationDelivery.deleteMany({
          where: {
            OR: nums.map((n) => ({ idempotencyKey: { startsWith: `owner:OWNER:NEW_ENQUIRY:${n}:` } })),
          },
        });
        await prisma.adminNotification.deleteMany({
          where: { eventKey: { in: nums.map((n) => `OWNER:NEW_ENQUIRY:${n}`) } },
        });
        await prisma.enquiry.deleteMany({ where: { id: { in: created.map((e) => e.id) } } });
      }
    } finally {
      await prisma.$disconnect();
    }
  });

  test('1. /nava-bridal-edit-2026.pdf serves valid downloadable PDF and homepage/collection/lookbook link to it cleanly', async ({
    page,
    request,
  }) => {
    const pdfRes = await request.get('/nava-bridal-edit-2026.pdf');
    expect(pdfRes.status()).toBe(200);
    expect(pdfRes.headers()['content-type']).toContain('application/pdf');
    const bodyBuf = await pdfRes.body();
    expect(bodyBuf.byteLength).toBeGreaterThan(2000);
    expect(bodyBuf.subarray(0, 7).toString('utf8')).toContain('%PDF-1.');

    await page.goto('/');
    const bannerPdfLink = page.locator('[data-testid="banner-download-lookbook-pdf"]');
    await expect(bannerPdfLink).toBeVisible();
    await expect(bannerPdfLink).toHaveAttribute('href', '/nava-bridal-edit-2026.pdf');
    await expect(bannerPdfLink).toHaveAttribute('download', 'nava-bridal-edit-2026.pdf');

    await page.goto('/collections/bridal-edit-2026');
    const colPdfLink = page.locator('[data-testid="collection-download-lookbook-pdf"]').first();
    await expect(colPdfLink).toBeVisible();
    await expect(colPdfLink).toHaveAttribute('href', '/nava-bridal-edit-2026.pdf');

    await page.goto('/lookbook/bridal-edit-2026');
    await expect(page.locator('[data-testid="lookbook-download-pdf-link"]')).toBeVisible();
    await expect(page.locator('button:has-text("Print Guide")')).toBeVisible();
  });

  test('2. Homepage 3 trust pillars render statically without click handlers or fake links', async ({ page }) => {
    await page.goto('/');
    const pillars = page.locator('[data-testid="home-trust-pillars"]');
    await expect(pillars).toBeVisible();
    await expect(pillars).toContainText('Handcrafted in Bengaluru');
    await expect(pillars).toContainText('Free 7-Day Size Exchange');
    await expect(pillars).toContainText('1-Micron 22K Gold Plating');

    // No clickable buttons or links inside static trust pillars
    await expect(pillars.locator('a, button')).toHaveCount(0);
  });

  test('3. /contact has non-sticky header, no floating search toggle, Consultation Hours, inline validation, honeypot & rate limit', async ({
    page,
    request,
  }) => {
    await page.goto('/contact');

    // Header on /contact is non-sticky and hides search toggle
    const headerPos = await page.locator('header').evaluate((el) => window.getComputedStyle(el).position);
    expect(headerPos).not.toBe('sticky');
    await expect(page.locator('button[aria-label="Search accessories"]')).toHaveCount(0);

    // Consultation hours visible
    await expect(page.locator('text=Consultation Hours')).toBeVisible();
    await expect(page.locator('text=Monday – Saturday: 10:00 AM – 7:30 PM IST')).toBeVisible();

    // Client-side validation catches short/missing input inline
    await page.waitForTimeout(1200);
    await page.fill('#contact-name', 'A');
    await page.click('button[type="submit"]');
    await expect(page.locator('[data-testid="contact-validation-error"]')).toBeVisible();

    // Honeypot rejects spam cleanly (400)
    const spamRes = await request.post('/api/enquiries', {
      data: {
        name: 'Spam Bot',
        phone: '+919900112233',
        notes: 'Promo link spam test message',
        honeypot: 'http://spam.example',
        clientTimestamp: Date.now() - 2500,
      },
    });
    expect(spamRes.status()).toBe(400);

    // Rate-limit enforces 429 on excessive burst from one IP (isolated XFF test IP)
    let hit429 = false;
    for (let i = 0; i < 23; i++) {
      const r = await request.post('/api/enquiries', {
        headers: { 'x-forwarded-for': '203.0.113.77' },
        data: {
          name: `Burst Patron ${i}`,
          phone: `+9198450${String(10000 + i)}`,
          notes: `Enquiry rate limit verification request #${i}`,
          clientTimestamp: Date.now() - 2000,
        },
      });
      if (r.status() === 429) {
        hit429 = true;
        break;
      }
    }
    expect(hit429).toBe(true);
  });
});
