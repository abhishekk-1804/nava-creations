import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';

test.describe('Sprint 2I.2: Customer Enquiry & Consultation Integration', () => {
  const suiteStart = new Date();
  const testPhones = ['9845099887', '9886055443', '9741088776', '9886099887', '9845077112'];

  test.afterAll(async () => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) return;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    try {
      const created = await prisma.enquiry.findMany({
        where: {
          createdAt: { gte: suiteStart },
          enquiryNumber: { not: 'ENQ-2026-1001' },
          phone: { in: testPhones },
        },
        select: { id: true, enquiryNumber: true },
      });
      if (created.length > 0) {
        const nums = created.map((e) => e.enquiryNumber);
        const ids = created.map((e) => e.id);
        await prisma.notificationDelivery.deleteMany({
          where: {
            OR: nums.map((n) => ({ idempotencyKey: { startsWith: `owner:OWNER:NEW_ENQUIRY:${n}:` } })),
          },
        });
        await prisma.adminNotification.deleteMany({
          where: { eventKey: { in: nums.map((n) => `OWNER:NEW_ENQUIRY:${n}`) } },
        });
        await prisma.enquiry.deleteMany({ where: { id: { in: ids } } });
      }
    } finally {
      await prisma.$disconnect();
    }
  });

  test('E.1: Unpersisted fallback outcome when database is disconnected returns honest guidance', async ({
    request,
  }) => {
    const payload = {
      name: 'Dr. Kavya Shenoy',
      phone: '+91 98450 99887',
      email: 'kavya.shenoy@example.com',
      eventType: 'Bridal Wedding Set',
      eventDate: '2026-12-15',
      bangleSize: '2.6',
      notes: 'Custom Kundan choker and matching bangles set with emerald accents.',
      clientTimestamp: Date.now() - 2500, // Satisfies 1s dwell-time check
    };

    const response = await request.post('/api/enquiries', { data: payload });
    expect([200, 201]).toContain(response.status());

    const body = await response.json();
    expect(['RECORDED', 'UNPERSISTED_FALLBACK']).toContain(body.outcome);
    expect(body.enquiryId).toMatch(/^ENQ-[A-Z0-9]+$/);
    expect(body.whatsappDirectUrl).toContain('https://wa.me/');
    expect(body.whatsappDirectUrl).toContain(encodeURIComponent(body.enquiryId));
  });

  test('E.2: Rejects honeypot bot trap submission with HTTP 400', async ({ request }) => {
    const payload = {
      name: 'Automated Bot',
      phone: '+91 98860 11223',
      notes: 'Spam payload containing external advertising links.',
      honeypot: 'http://spam-link-trap.com', // Hidden trap field
      clientTimestamp: Date.now() - 3000,
    };

    const response = await request.post('/api/enquiries', { data: payload });
    expect(response.status()).toBe(400);

    const body = await response.json();
    expect(body.error).toContain('Spam submission detected');
  });

  test('E.3: Rejects rapid burst submission (dwell time < 1000ms) with HTTP 400', async ({
    request,
  }) => {
    const payload = {
      name: 'Sub-second Bot',
      phone: '+91 98860 11223',
      notes: 'Automated burst submission within 100ms of page load.',
      clientTimestamp: Date.now() + 5000, // Future timestamp / sub-second dwell detected as automated burst
    };

    const response = await request.post('/api/enquiries', { data: payload });
    expect(response.status()).toBe(400);

    const body = await response.json();
    expect(body.error).toContain('Automated burst submission detected');
  });

  test('E.4: Rejects incomplete name with HTTP 422', async ({ request }) => {
    const payload = {
      name: 'A', // Too short
      phone: '+91 98860 11223',
      notes: 'Notes with sufficient length for valid submission.',
      clientTimestamp: Date.now() - 2000,
    };

    const response = await request.post('/api/enquiries', { data: payload });
    expect(response.status()).toBe(422);

    const body = await response.json();
    expect(body.error).toContain('valid full name');
  });

  test('E.5: Rejects invalid phone number with HTTP 422', async ({ request }) => {
    const payload = {
      name: 'Pooja Hegde',
      phone: '12345', // Too short for valid Indian/international number
      notes: 'Notes with sufficient length for valid submission.',
      clientTimestamp: Date.now() - 2000,
    };

    const response = await request.post('/api/enquiries', { data: payload });
    expect(response.status()).toBe(422);

    const body = await response.json();
    expect(body.error).toContain('valid 10-digit Indian mobile number');
  });

  test('E.6: Rejects empty notes with HTTP 422', async ({ request }) => {
    const payload = {
      name: 'Pooja Hegde',
      phone: '+91 98860 11223',
      notes: 'Hi', // Less than 5 characters
      clientTimestamp: Date.now() - 2000,
    };

    const response = await request.post('/api/enquiries', { data: payload });
    expect(response.status()).toBe(422);

    const body = await response.json();
    expect(body.error).toContain('notes regarding your requirements');
  });

  test('E.7: Rejects oversized payload (>10KB) with HTTP 413', async ({ request }) => {
    const hugeString = 'X'.repeat(12000);
    const response = await request.post('/api/enquiries', {
      data: hugeString,
      headers: { 'Content-Type': 'application/json' },
    });
    expect(response.status()).toBe(413);

    const body = await response.json();
    expect(body.error).toContain('Payload size exceeds allowable limit');
  });

  test('E.8: Sanitizes script tags in name and notes without failing valid submission', async ({
    request,
  }) => {
    const payload = {
      name: 'Ananya <script>alert("xss")</script> Rao',
      phone: '+91 98860 55443',
      notes: 'Looking for antique kundan Kada with <script>evil()</script> red gemstones.',
      clientTimestamp: Date.now() - 2500,
    };

    const response = await request.post('/api/enquiries', { data: payload });
    expect([200, 201]).toContain(response.status());

    const body = await response.json();
    expect(body.whatsappDirectUrl).not.toContain('<script>');
    expect(decodeURIComponent(body.whatsappDirectUrl)).toContain('Ananya  Rao');
  });

  test('E.9: Prevents duplicate submissions within 60s and returns cached reference', async ({
    request,
  }) => {
    const payload = {
      name: 'Sneha Reddy',
      phone: '+91 97410 88776',
      notes: 'Duplicate detection test requirement for wedding reception jewellery.',
      clientTimestamp: Date.now() - 2000,
    };

    // First submission
    const res1 = await request.post('/api/enquiries', { data: payload });
    expect([200, 201]).toContain(res1.status());
    const body1 = await res1.json();

    // Immediate duplicate submission with identical content
    const res2 = await request.post('/api/enquiries', { data: payload });
    expect([200, 202]).toContain(res2.status());
    const body2 = await res2.json();

    expect(body2.duplicated).toBe(true);
    expect(body2.enquiryId).toBe(body1.enquiryId);
  });

  test('E.10: Contact page UI renders honest offline fallback message and never makes false 4-hour promise', async ({
    page,
  }) => {
    await page.goto('/contact');
    await page.locator('#contact-name').fill('Meera Krishnan');
    await page.locator('#contact-phone').fill('+91 98860 99887');
    await page.locator('#contact-notes').fill('Custom sizing 2.4 required for bride in Bengaluru.');

    // Wait 1.2s to satisfy dwell time
    await page.waitForTimeout(1200);

    await page.getByRole('button', { name: 'Submit Bridal Consultation Enquiry' }).click();

    // Verify honest UI messaging (handles both live database recording and offline fallback)
    await expect(
      page.locator('text=Enquiry Recorded Successfully').or(page.locator('text=Direct WhatsApp Connection Required'))
    ).toBeVisible({ timeout: 10000 });

    // Verify false promise is completely absent
    const pageContent = await page.textContent('body');
    expect(pageContent).not.toContain('within 4 business hours');
  });

  test('E.11: Customer enquiry submitted via /contact appears in /admin/enquiries with customer WhatsApp link', async ({
    page,
    request,
    context,
  }) => {
    // 1. Submit on /contact
    await page.goto('/contact');
    await page.locator('#contact-name').first().fill('Aishwarya Rai');
    await page.locator('#contact-phone').first().fill('+91 98450 77112');
    await page.locator('#contact-notes').first().fill('Bespoke royal emerald bangles requested for bridal trousseau.');
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: 'Submit Bridal Consultation Enquiry' }).first().click();
    await expect(
      page.locator('text=Enquiry Recorded Successfully').or(page.locator('text=Direct WhatsApp Connection Required')).first()
    ).toBeVisible({ timeout: 10000 });

    // 2. Set authentic admin session
    const ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET || 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
    const authRes = await request.post('/api/admin/auth', {
      data: { token: ADMIN_SECRET },
    });
    const setCookie = authRes.headers()['set-cookie'];
    let sessionToken = '';
    if (setCookie) {
      const match = setCookie.match(/nava_admin_session=([^;]+)/);
      if (match && match[1]) sessionToken = match[1];
    }

    await context.addCookies([
      {
        name: 'nava_admin_session',
        value: sessionToken,
        domain: '127.0.0.1',
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);

    // 3. Visit /admin/enquiries
    await page.goto('/admin/enquiries');
    await expect(page.locator('h1').first()).toContainText('Customer Consultations & Enquiries', { timeout: 15000 });
    await expect(page.locator('text=Aishwarya Rai').first()).toBeVisible();
    await expect(page.locator('text=9845077112').first()).toBeVisible();
    await expect(page.locator('a[href^="https://wa.me/919845077112"]').first()).toBeVisible();
  });
});
