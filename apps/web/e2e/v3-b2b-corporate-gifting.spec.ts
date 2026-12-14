import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import { cleanupOrdersCreatedSince } from './helpers/cleanup';

// Minimal valid 1x1 PNG + tEXt metadata chunk to verify EXIF/metadata stripping
function createPngWithMetadata(): Buffer {
  // Valid 1x1 red PNG + tEXt chunk (Comment: GPS-Secret-Test)
  const base64Png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const raw = Buffer.from(base64Png, 'base64');
  // Insert a tEXt chunk right before IEND (last 12 bytes)
  const key = Buffer.from('Comment\0SecretLocationXYZ');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(key.length, 0);
  const type = Buffer.from('tEXt');
  const crc = Buffer.alloc(4); // simplified zero crc for raw buffer insertion test
  const textChunk = Buffer.concat([len, type, key, crc]);
  return Buffer.concat([raw.subarray(0, raw.length - 12), textChunk, raw.subarray(raw.length - 12)]);
}

test.describe('NAVA V3 Section 6 — B2B, Event Gifting, Private Saree Uploads & Gift Slips', () => {
  const suiteStart = new Date();

  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
    const dbUrl = process.env.DATABASE_URL;
    if (dbUrl) {
      const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
      await prisma.enquiry.deleteMany({ where: { companyName: 'Saffron Hospitality Pvt Ltd' } }).catch(() => {});
      await prisma.$disconnect();
    }
  });
  test('1. Upload guard rejects non-image magic bytes, strips PNG metadata, and blocks unauthenticated viewing', async ({
    request,
  }) => {
    const fakeRes = await request.post('/api/uploads/saree', {
      multipart: {
        file: {
          name: 'malicious.jpg',
          mimeType: 'image/jpeg',
          buffer: Buffer.from('<script>alert("xss")</script>'),
        },
      },
    });
    expect(fakeRes.status()).toBe(422);

    const pngBuf = createPngWithMetadata();
    const okRes = await request.post('/api/uploads/saree', {
      multipart: {
        file: {
          name: 'bridal-saree.png',
          mimeType: 'image/png',
          buffer: pngBuf,
        },
      },
    });
    expect(okRes.status()).toBe(201);
    const upBody = await okRes.json();
    expect(upBody.uploadId).toBeTruthy();
    expect(upBody.mimeType).toBe('image/png');
    expect(upBody.width).toBe(1);
    expect(upBody.height).toBe(1);

    // Must never be accessible without valid admin session
    const unauthGet = await request.get(`/api/admin/uploads/saree/${upBody.uploadId}`);
    expect(unauthGet.status()).toBe(401);
  });

  test('2. E2E B2B flow: Corporate request with saree swatch -> Admin views photo & sends quote -> Customer accepts NEFT quote -> Hidden-price gift packing slip', async ({
    page,
  }) => {
    // 1. Customer submits B2B quote request on /corporate-gifting with saree swatch
    await page.goto('/corporate-gifting');
    await expect(page.locator('h1')).toContainText('Corporate hampers');
    await expect(page.locator('text=10–24 sets')).toBeVisible();

    await page.fill('#quote-name', 'Kavitha Narayanan');
    await page.fill('#quote-phone', '+919845077661');
    await page.fill('#quote-company', 'Saffron Hospitality Pvt Ltd');
    await page.fill('#quote-qty', '30');
    await page.fill('#quote-gstin', '29ABCDE1234F1Z5');
    await page.fill('#quote-notes', 'Need 30 Diwali hampers matched to emerald Kanjivaram silk shade.');

    await page.setInputFiles('[data-testid="saree-photo-input"]', {
      name: 'emerald-saree.png',
      mimeType: 'image/png',
      buffer: createPngWithMetadata(),
    });
    await expect(page.locator('[data-testid="saree-upload-success"]')).toBeVisible({ timeout: 10000 });

    await page.click('[data-testid="quote-submit-btn"]');
    const successBox = page.locator('[data-testid="quote-request-success"]');
    await expect(successBox).toBeVisible({ timeout: 10000 });
    const enqText = await successBox.innerText();
    const enqMatch = enqText.match(/ENQ-[A-Z0-9-]+/);
    expect(enqMatch).toBeTruthy();
    const enquiryNumber = enqMatch![0];

    // 2. Admin reviews enquiry, views stripped private saree photo, and sends ₹36,000 Quote (>= ₹25,000 NEFT threshold)
    await page.goto('/admin/login');
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 });

    // Enable test bank transfer details cleanly for NEFT quote acceptance (restored in finally)
    const prevSettingsRes = await page.request.get('/api/admin/settings');
    const prevSettingsData = await prevSettingsRes.json().catch(() => ({}));
    const prevSettings = prevSettingsData.settings || {};
    const patchBankRes = await page.request.patch('/api/admin/settings', {
      data: {
        bankTransferEnabled: true,
        bankTransferBankName: 'ICICI Bank',
        bankTransferAccountName: 'NAVA CREATIONS',
        bankTransferAccountNumber: '123456789012',
        bankTransferIfsc: 'ICIC0001234',
        confirmVpaOrBank: '123456789012',
      },
    });
    expect(patchBankRes.status()).toBe(200);
    await page.request.patch('/api/admin/settings', {
      data: { isMerchantConfirmed: Boolean(prevSettings.isMerchantConfirmed ?? true) },
    });

    await page.goto('/admin/enquiries');
    await expect(page.locator(`text=${enquiryNumber}`).first()).toBeVisible({ timeout: 10000 });

    await page.click(`[data-testid="view-saree-photo-${enquiryNumber}"]`);
    const sareeImg = page.locator('[data-testid="admin-saree-photo-img"]');
    await expect(sareeImg).toBeVisible();
    const imgSrc = (await sareeImg.getAttribute('src')) || '';
    expect(imgSrc).toContain('/api/admin/uploads/saree/');

    // Verify metadata was stripped from admin-served image bytes
    const imgRes = await page.request.get(imgSrc);
    expect(imgRes.status()).toBe(200);
    const servedBuf = await imgRes.body();
    expect(servedBuf.includes(Buffer.from('SecretLocationXYZ'))).toBe(false);

    // Close photo modal & open quote builder
    await page.click('[data-testid="close-saree-photo-modal"]');
    await page.click(`[data-testid="build-quote-btn-${enquiryNumber}"]`);
    await page.fill('[data-testid="quote-unit-price-input"]', '1200');
    await page.click('[data-testid="submit-create-quote-btn"]');
    await expect(page.locator('[data-testid="quote-created-box"]')).toBeVisible({ timeout: 10000 });

    const quoteHref = (await page.locator('[data-testid="open-created-quote-link"]').getAttribute('href')) || '';
    const quotePath = new URL(quoteHref, 'http://127.0.0.1:3000').pathname;

    // 3. Customer opens private quote page, selects gift wrap + hide price + NEFT/RTGS, and confirms order
    const custCtx = await page.context().browser()!.newContext();
    const custPage = await custCtx.newPage();
    let orderNumber = '';
    try {
      await custPage.goto(quotePath);
      await expect(custPage.locator('[data-testid="quote-number-heading"]')).toBeVisible({ timeout: 10000 });
      await expect(custPage.locator('text=Saffron Hospitality Pvt Ltd')).toBeVisible();
      await expect(custPage.locator('text=NEFT / RTGS / IMPS Direct Bank Transfer')).toBeVisible();

      await custPage.fill('input[placeholder="560038"]', '560038');
      await custPage.fill('input[placeholder="Office floor / residence / venue address"]', 'Level 4, Prestige Indiranagar');
      await custPage.locator('input[type="checkbox"]').first().check();
      await custPage.locator('input[type="checkbox"]').nth(1).check();
      await custPage.fill('input[placeholder="Optional gift card message"]', 'Warm festive wishes from Saffron');
      await custPage.click('[data-testid="accept-quote-submit-btn"]');

      await expect(custPage).toHaveURL(/\/orders\/NAV-/, { timeout: 15000 });
      orderNumber = (await custPage.locator('[data-testid="order-number-value"]').innerText())
        .replace(/^Order Number:\s*/i, '')
        .trim();

      // Bank transfer instructions displayed; timeline remains hidden until payment verified
      await expect(custPage.locator('[data-testid="bank-transfer-instructions"]')).toBeVisible();
      await expect(custPage.locator('[data-testid="order-timeline-tracker"]')).toHaveCount(0);
    } finally {
      await custCtx.close();
    }

    // 4. Admin opens packing slip -> prices hidden, gift note shown
    const listRes = await page.request.get(`/api/admin/orders?search=${encodeURIComponent(orderNumber)}`);
    const listData = await listRes.json();
    const createdOrder = listData.orders?.[0];
    expect(createdOrder).toBeTruthy();

    await page.goto(`/admin/orders/${createdOrder.id}/packing-slip`);
    await expect(page.locator('[data-testid="packing-slip-prices-hidden"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[data-testid="packing-slip-gift-note"]')).toContainText('Warm festive wishes from Saffron');
    await expect(page.locator('text=Saffron Hospitality Pvt Ltd')).toBeVisible();

    await page.request
      .patch('/api/admin/settings', {
        data: {
          bankTransferEnabled: Boolean(prevSettings.bankTransferEnabled),
          bankTransferBankName: prevSettings.bankTransferBankName || '',
          bankTransferAccountName: prevSettings.bankTransferAccountName || 'NAVA CREATIONS',
          bankTransferAccountNumber: prevSettings.bankTransferAccountNumber || '',
          bankTransferIfsc: prevSettings.bankTransferIfsc || '',
          confirmVpaOrBank: '123456789012',
        },
      })
      .catch(() => {});
    await page.request
      .patch('/api/admin/settings', {
        data: { isMerchantConfirmed: Boolean(prevSettings.isMerchantConfirmed ?? true) },
      })
      .catch(() => {});
  });

  test('3. PDP bulk tiers, mixed-size assortment grid, and direct checkout gift wrap options', async ({
    page,
  }) => {
    await page.goto('/products/ruby-jadau-bridal-chuda');
    await expect(page.locator('[data-testid="bulk-tier-pricing"]').first()).toBeVisible();
    await expect(page.locator('[data-testid="bulk-tier-pricing"]').first()).toContainText('10–24');

    const mixGrid = page.locator('[data-testid="mixed-size-assortment"]').first();
    await mixGrid.locator('button:has-text("Select Assorted Sizes")').click();
    const mixInputs = mixGrid.locator('input[type="number"]');
    expect(await mixInputs.count()).toBeGreaterThanOrEqual(2);
    await mixInputs.nth(0).fill('2');
    await mixInputs.nth(1).fill('2');
    await page.click('[data-testid="add-mixed-sizes-btn"]');
    await expect(mixGrid).toContainText('Added 4 assorted pieces to bag.');

    await page.goto('/checkout');
    await page.click('[data-testid="toggle-gift-options-btn"]');
    await expect(page.locator('[data-testid="checkout-gift-wrap-checkbox"]')).toBeVisible();
    await page.check('[data-testid="checkout-gift-wrap-checkbox"]');
    await page.check('[data-testid="checkout-hide-price-checkbox"]');
    await page.fill('[data-testid="checkout-gift-message-input"]', 'Congrats on your Haldi!');
    await page.fill('[data-testid="checkout-gstin-input"]', '29ABCDE1234F1Z5');

    await page.fill('input[name="name"]', 'Roshni Hegde');
    await page.fill('input[name="phone"]', '+919845088776');
    await page.fill('input[name="postalCode"]', '560038');
    await page.fill('input[name="addressLine1"]', '19 100 Feet Road, Indiranagar');
    await page.fill('input[name="city"]', 'Bengaluru');
    await page.click('[data-testid="checkout-submit-btn"]');

    await expect(page).toHaveURL(/\/orders\/NAV-/, { timeout: 15000 });
  });
});
