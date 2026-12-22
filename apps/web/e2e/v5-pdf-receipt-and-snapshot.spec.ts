import assert from 'node:assert/strict';
import path from 'node:path';
import zlib from 'node:zlib';
import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import {
  formatInrIndian,
  sanitizePdfText,
  generateOrderReceiptPdf,
  generateGiftSlipPdf,
} from '../lib/order-pdf-generator';
import {
  getIndianFinancialYear,
  formatTaxInvoiceNumber,
  formatCreditNoteNumber,
  isTaxInvoiceEligible,
  buildOrderDocumentSnapshot,
  buildCreditNoteSnapshot,
  buildGiftSlipData,
} from '../lib/order-document-service';
import { SettingsService } from '../lib/settings-service';
import { findCopyGuardViolations } from '../lib/copy-guard';
import { registerAndVerifyCustomerApi } from './helpers/auth-test-helper';
import { cleanupTestOrders } from './helpers/cleanup';

// Load isolated test DB environment safely
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { loadEnvTest, verifyTestDatabaseSafeguards } = require(path.resolve(__dirname, '../../../scripts/test-db-guard'));
verifyTestDatabaseSafeguards();
Object.assign(process.env, loadEnvTest());

const prisma = new PrismaClient();
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET || '';

function parseCMap(cmapStr: string): Map<string, string> {
  const map = new Map<string, string>();
  const decodeHex = (hex: string) => {
    let s = '';
    for (let i = 0; i < hex.length; i += 4) {
      s += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
    }
    return s;
  };
  // Parse beginbfchar blocks
  for (const blk of cmapStr.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    const content = blk[1] || '';
    for (const m of content.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const src = m[1]?.toUpperCase();
      const dst = m[2];
      if (src && dst && dst.length % 4 === 0) map.set(src, decodeHex(dst));
    }
  }
  // Parse beginbfrange blocks
  for (const blk of cmapStr.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const content = blk[1] || '';
    for (const m of content.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const start = parseInt(m[1] || '0', 16);
      const end = parseInt(m[2] || '0', 16);
      let dstCode = parseInt(m[3] || '0', 16);
      const width = m[1]?.length ?? 4;
      for (let cp = start; cp <= end && cp - start < 2048; cp++) {
        map.set(cp.toString(16).toUpperCase().padStart(width, '0'), String.fromCodePoint(dstCode));
        dstCode++;
      }
    }
  }
  return map;
}

function decodePdfTextRuns(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes).toString('latin1');
  const out: string[] = [raw];

  // Decode UTF-16BE Info dictionary hex strings (e.g. /Title <FEFF...>)
  for (const m of raw.matchAll(/<FEFF([0-9A-Fa-f]+)>/g)) {
    const hex = m[1] || '';
    let s = '';
    for (let i = 0; i + 3 < hex.length; i += 4) {
      s += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
    }
    if (s) out.push(s);
  }

  // Extract indirect objects from raw PDF AND compressed ObjStm streams
  const streamBodies = new Map<number, string>();
  const objHeaders = new Map<number, string>();
  for (const m of raw.matchAll(/(\d+)\s+0\s+obj([\s\S]*?)endobj/g)) {
    const objId = Number(m[1]);
    const body = m[2] || '';
    const hdr = body.split('stream')[0] || body;
    objHeaders.set(objId, hdr);
    const sm = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(body);
    if (sm?.[1]) {
      try {
        const inflated = zlib.inflateSync(Buffer.from(sm[1], 'latin1')).toString('latin1');
        streamBodies.set(objId, inflated);
        // Unpack PDF /ObjStm dictionaries (e.g. Font objects & Info dict!)
        if (hdr.includes('/Type /ObjStm')) {
          const firstMatch = /\/First\s+(\d+)/.exec(hdr);
          const nMatch = /\/N\s+(\d+)/.exec(hdr);
          if (firstMatch?.[1] && nMatch?.[1]) {
            const firstOffset = Number(firstMatch[1]);
            const count = Number(nMatch[1]);
            const pairs = inflated.slice(0, firstOffset).trim().split(/\s+/).map(Number);
            const dataRegion = inflated.slice(firstOffset);
            for (let i = 0; i < count; i++) {
              const id = pairs[i * 2];
              const start = pairs[i * 2 + 1];
              const nextStart = i + 1 < count ? pairs[(i + 1) * 2 + 1] : dataRegion.length;
              if (id !== undefined && start !== undefined && nextStart !== undefined) {
                objHeaders.set(id, dataRegion.slice(start, nextStart));
              }
            }
          }
        }
      } catch {
        // Ignore non-deflate streams
      }
    }
  }

  // Build map from Font object ID -> parsed ToUnicode CMap
  const fontObjToCmap = new Map<number, Map<string, string>>();
  for (const [objId, hdr] of objHeaders.entries()) {
    const tuMatch = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(hdr);
    if (tuMatch?.[1]) {
      const cmapBody = streamBodies.get(Number(tuMatch[1]));
      if (cmapBody) fontObjToCmap.set(objId, parseCMap(cmapBody));
    }
  }

  // Map resource font aliases (e.g. /NotoSans-Regular-7098480789 -> objId)
  const fontAliasToCmap = new Map<string, Map<string, string>>();
  for (const [, hdr] of objHeaders.entries()) {
    for (const fm of hdr.matchAll(/\/([A-Za-z0-9._+-]+)\s+(\d+)\s+0\s+R/g)) {
      const alias = fm[1];
      const refId = Number(fm[2]);
      const cmap = fontObjToCmap.get(refId);
      if (alias && cmap) fontAliasToCmap.set(alias, cmap);
    }
  }

  // Decode content streams using active font alias
  for (const [, s] of streamBodies.entries()) {
    if (!s.includes(' Tj')) continue;
    let activeCmap: Map<string, string> | undefined;
    let line = '';
    for (const tok of s.matchAll(/\/([A-Za-z0-9._+-]+)\s+[\d.]+\s+Tf|<([0-9A-Fa-f]+)>\s*Tj/g)) {
      if (tok[1]) {
        activeCmap = fontAliasToCmap.get(tok[1]);
      } else if (tok[2] && activeCmap) {
        const hex = tok[2].toUpperCase();
        for (let i = 0; i < hex.length; i += 4) {
          line += activeCmap.get(hex.slice(i, i + 4)) ?? '';
        }
        line += ' ';
      }
    }
    if (line.trim()) out.push(line);
  }
  return out.join('\n');
}

async function getAdminCookie(request: import('@playwright/test').APIRequestContext): Promise<string> {
  const authRes = await request.post(`${BASE}/api/admin/auth`, {
    data: { secretKey: ADMIN_SECRET },
  });
  expect(authRes.status()).toBe(200);
  const setCookie = authRes.headers()['set-cookie'] || '';
  const m = /nava_admin_session=([^;]+)/.exec(setCookie);
  const tok = m?.[1];
  expect(tok).toBeTruthy();
  return tok as string;
}

test.describe('V5 Part A: Immutable PDF Order Receipt, Gift Slip & Tax Snapshot', () => {
  const createdOrderNumbers: string[] = [];
  const createdEmails: string[] = [];
  const createdVariantIdsToRestore: Array<{ id: string; title: string; pricePaise: number }> = [];
  const stockToRestore: Array<{ variantId: string; availableQty: number }> = [];
  let savedSettingsSnapshot: Record<string, unknown> | null = null;

  test.afterAll(async () => {
    // Restore settings if modified
    if (savedSettingsSnapshot) {
      await prisma.storeSetting
        .update({
          where: { key: 'studio_settings' },
          data: { value: JSON.stringify(savedSettingsSnapshot) },
        })
        .catch(() => {});
    }
    // Restore variant title/price if mutated
    for (const v of createdVariantIdsToRestore) {
      await prisma.productVariant
        .update({ where: { id: v.id }, data: { title: v.title, pricePaise: v.pricePaise } })
        .catch(() => {});
    }
    await cleanupTestOrders(createdOrderNumbers);
    for (const s of stockToRestore) {
      await prisma.inventoryItem
        .update({ where: { variantId: s.variantId }, data: { availableQty: s.availableQty } })
        .catch(() => {});
    }
    await prisma.invoiceSequence.deleteMany({}).catch(() => {});
    if (createdEmails.length > 0) {
      await prisma.customerSession.deleteMany({
        where: { user: { email: { in: createdEmails } } },
      });
      await prisma.user.deleteMany({
        where: { email: { in: createdEmails } },
      });
    }
    await prisma.$disconnect();
  });

  test('1. Pure-Node Unicode PDF generator: Indian ₹ grouping, Kannada/Devanagari/120+ char address, 2.10 string, Order Receipt vs Tax Invoice, Credit Note, price-free Gift Slip', async () => {
    // Currency Indian grouping
    assert.equal(formatInrIndian(12345600), '₹1,23,456');
    assert.equal(formatInrIndian(319900), '₹3,199');
    assert.equal(formatInrIndian(100050), '₹1,000.50');
    assert.equal(formatInrIndian(0), '₹0');

    // Financial year & <=16-char sequential numbers
    assert.equal(getIndianFinancialYear(new Date('2026-12-22T10:00:00Z')), '2026-27');
    assert.equal(getIndianFinancialYear(new Date('2026-03-31T17:00:00Z')), '2025-26');
    assert.equal(getIndianFinancialYear(new Date('2026-04-01T00:00:00Z')), '2026-27');
    const taxNum = formatTaxInvoiceNumber('2026-27', 1);
    assert.equal(taxNum, 'NV2627/00001');
    assert.ok(taxNum.length <= 16);
    const cnNum = formatCreditNoteNumber('2026-27', 7);
    assert.equal(cnNum, 'CN2627/00007');
    assert.ok(cnNum.length <= 16);

    // Control character stripping & truncation
    const dirty = sanitizePdfText('Hello\x00\x07\u202EWorld\nLine2', 50);
    assert.ok(!dirty.includes('\x00') && !dirty.includes('\u202E'));

    const baseSettings = await SettingsService.getSettings();
    const nonGstSettings = {
      ...baseSettings,
      gstStatus: 'none' as const,
      taxInvoiceCaConfirmed: false,
      studioGstin: '',
      receiptLegalTitle: 'Order Receipt',
    };
    const gstUnconfirmedSettings = {
      ...baseSettings,
      gstStatus: 'regular' as const,
      taxInvoiceCaConfirmed: false,
      studioGstin: '29ABCDE1234F1Z5',
    };
    const gstConfirmedSettings = {
      ...baseSettings,
      gstStatus: 'regular' as const,
      taxInvoiceCaConfirmed: true,
      studioGstin: '29ABCDE1234F1Z5',
      originStateCode: '29',
    };

    assert.equal(isTaxInvoiceEligible(nonGstSettings), false);
    assert.equal(isTaxInvoiceEligible(gstUnconfirmedSettings), false);
    assert.equal(isTaxInvoiceEligible(gstConfirmedSettings), true);

    const longAddr =
      'Plot 42B, श्री लक्ष्मी निवास / ಶ್ರೀ ಲಕ್ಷ್ಮಿ ನಿವಾಸ, Near Heritage Temple Road, Indiranagar 2nd Stage, Opposite Botanical Park, Bengaluru Metropolitan Area';
    assert.ok(longAddr.length > 120);

    const sampleOrder = {
      id: 'ord-unit-test-1',
      orderNumber: 'NAV-UNIT20261',
      status: 'PAYMENT_CONFIRMED',
      paymentState: 'paid',
      paymentMethod: 'UPI_MERCHANT_QR',
      subtotalPaise: 12345600,
      discountPaise: 0,
      shippingPaise: 0,
      taxPaise: 0,
      totalPaise: 12345600,
      shippingAddress: {
        name: 'ಪ್ರಿಯಾ ಶರ್ಮಾ (Priya Sharma)',
        phone: '+919845000001',
        addressLine1: longAddr,
        city: 'Bengaluru',
        stateName: 'Karnataka',
        stateCode: '29',
        postalCode: '560038',
      },
      giftWrap: true,
      giftMessage: 'शुभकामनाएं! Wishing you endless joy on your wedding day.',
      hidePriceOnPackingSlip: true,
      createdAt: new Date('2026-12-22T06:30:00Z'),
      items: [
        {
          sku: 'NAV-TEST-210',
          title: 'Royal Bridal Jadau Chuda Set (Size 2.10)',
          quantity: 1,
          unitPricePaise: 12345600,
          totalPaise: 12345600,
          hsnCode: '7117',
          variant: { size: '2.10' },
        },
      ],
      payments: [
        {
          status: 'VERIFIED',
          verifiedTransactionId: '635512349876',
          verifiedAt: new Date('2026-12-22T07:00:00Z'),
        },
      ],
    };

    // Default snapshot -> Order Receipt (never Tax Invoice), preserves "2.10" & masks UTR
    const receiptSnap = buildOrderDocumentSnapshot({
      order: sampleOrder,
      settings: nonGstSettings,
      documentNumber: 'RCPT-NAV-UNIT20261',
      financialYear: null,
    });
    assert.equal(receiptSnap.documentType, 'ORDER_RECEIPT');
    assert.equal(receiptSnap.title, 'Order Receipt');
    assert.equal(receiptSnap.isTaxInvoice, false);
    assert.equal(receiptSnap.items[0]?.bangleSize, '2.10');
    assert.equal(receiptSnap.payment.maskedPaymentRef, '••••••••9876');
    assert.ok(!JSON.stringify(receiptSnap).includes('635512349876'));

    const receiptPdf = await generateOrderReceiptPdf(receiptSnap);
    assert.equal(Buffer.from(receiptPdf.slice(0, 5)).toString('ascii'), '%PDF-');
    assert.ok(receiptPdf.length > 10_000);
    const receiptDecoded = decodePdfTextRuns(receiptPdf);
    assert.ok(
      receiptDecoded.includes('ORDER RECEIPT') || receiptDecoded.includes('Order Receipt'),
      'Expected receipt PDF to render Order Receipt title'
    );
    assert.ok(!receiptDecoded.toUpperCase().includes('TAX INVOICE'));
    assert.ok(receiptDecoded.includes('₹1,23,456'), 'Expected Indian rupee grouping ₹1,23,456 in receipt PDF');
    assert.ok(receiptDecoded.includes('2.10'), 'Expected bangle size string 2.10 preserved in receipt PDF');
    assert.ok(!receiptDecoded.includes('635512349876'), 'Expected raw UTR never rendered in receipt PDF');

    // Regular GST + CA confirmed -> Intra-state CGST/SGST split (no IGST)
    const taxIntraSnap = buildOrderDocumentSnapshot({
      order: sampleOrder,
      settings: gstConfirmedSettings,
      documentNumber: 'NV2627/00001',
      financialYear: '2026-27',
    });
    assert.equal(taxIntraSnap.documentType, 'TAX_INVOICE');
    assert.equal(taxIntraSnap.title, 'Tax Invoice');
    assert.equal(taxIntraSnap.isInterState, false);
    assert.ok(taxIntraSnap.totals.cgstPaise > 0 && taxIntraSnap.totals.sgstPaise > 0);
    assert.equal(taxIntraSnap.totals.igstPaise, 0);
    assert.equal(
      taxIntraSnap.totals.taxableSubtotalPaise +
        taxIntraSnap.totals.cgstPaise +
        taxIntraSnap.totals.sgstPaise,
      sampleOrder.totalPaise
    );

    const taxPdf = await generateOrderReceiptPdf(taxIntraSnap);
    assert.equal(Buffer.from(taxPdf.slice(0, 5)).toString('ascii'), '%PDF-');

    // Inter-state (Maharashtra 27) -> IGST only
    const taxInterSnap = buildOrderDocumentSnapshot({
      order: {
        ...sampleOrder,
        shippingAddress: { ...sampleOrder.shippingAddress, stateName: 'Maharashtra', stateCode: '27' },
      },
      settings: gstConfirmedSettings,
      documentNumber: 'NV2627/00002',
      financialYear: '2026-27',
    });
    assert.equal(taxInterSnap.isInterState, true);
    assert.ok(taxInterSnap.totals.igstPaise > 0);
    assert.equal(taxInterSnap.totals.cgstPaise, 0);
    assert.equal(taxInterSnap.totals.sgstPaise, 0);

    // Credit Note linked to parent snapshot leaves parent immutable
    const cnSnap = buildCreditNoteSnapshot({
      parentSnapshot: taxIntraSnap,
      documentNumber: 'CN2627/00001',
      financialYear: '2026-27',
      reason: 'Customer cancelled before dispatch',
      creditAmountPaise: taxIntraSnap.totals.grandTotalPaise,
    });
    assert.equal(cnSnap.documentType, 'CREDIT_NOTE');
    assert.equal(cnSnap.creditNote?.originalDocumentNumber, 'NV2627/00001');
    assert.equal(taxIntraSnap.documentType, 'TAX_INVOICE');
    const cnPdf = await generateOrderReceiptPdf(cnSnap);
    assert.equal(Buffer.from(cnPdf.slice(0, 5)).toString('ascii'), '%PDF-');

    // Gift Slip strictly omits prices, totals, discounts, ₹ symbol, payment refs
    const giftData = buildGiftSlipData(sampleOrder, nonGstSettings);
    const giftJson = JSON.stringify(giftData);
    assert.ok(!giftJson.includes('123456'));
    assert.ok(!giftJson.includes('₹'));
    assert.ok(!giftJson.includes('635512349876'));
    assert.ok(!giftJson.includes('UPI'));
    assert.equal(giftData.items[0]?.bangleSize, '2.10');

    const giftPdf = await generateGiftSlipPdf(giftData);
    assert.equal(Buffer.from(giftPdf.slice(0, 5)).toString('ascii'), '%PDF-');
    const giftPdfText = decodePdfTextRuns(giftPdf);
    assert.ok(
      giftPdfText.includes('COMPLIMENTARY GIFT SLIP') || giftPdfText.includes('Gift Slip'),
      'Expected gift slip PDF heading'
    );
    assert.ok(!giftPdfText.includes('1,23,456'));
    assert.ok(!giftPdfText.includes('9876'));
    assert.ok(!giftPdfText.includes('Grand Total'));
    assert.ok(!giftPdfText.includes('Subtotal'));
    assert.ok(giftPdfText.includes('2.10'), 'Expected bangle size string 2.10 preserved in gift slip PDF');
  });

  test('2. API & Browser E2E: UPI 409/403 before verify -> 200 PDF after verify, COD 409 before dispatch -> 200 after dispatch, IDOR/TRACK_READ blocked, immutability + CREDIT_NOTE, Gift Slip, UI buttons', async ({
    browser,
    request,
    page,
  }) => {
    const suffix = `${Date.now()}`;
    const adminCookie = await getAdminCookie(request);

    // Save current studio_settings JSON for cleanup restoration
    const stRow = await prisma.storeSetting.findUnique({ where: { key: 'studio_settings' } });
    if (stRow?.value) {
      try {
        savedSettingsSnapshot = JSON.parse(stRow.value);
      } catch {}
    }

    // Register Customer A and Customer B (strict isolation test)
    const emailA = `pdf.owner.${suffix}@example.com`;
    const emailB = `pdf.other.${suffix}@example.com`;
    createdEmails.push(emailA, emailB);
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    try {
      const regA = await registerAndVerifyCustomerApi(ctxA.request, prisma, {
        name: 'Ananya PDF Owner',
        email: emailA,
        password: 'PdfUserA@2026',
      });
      expect(regA.regRes.status()).toBe(201);
      const regB = await registerAndVerifyCustomerApi(ctxB.request, prisma, {
        name: 'Other Buyer B',
        email: emailB,
        password: 'PdfUserB@2026',
      });
      expect(regB.regRes.status()).toBe(201);

      // Snapshot stock on non-fixture variant var-1-24 so verified+cancelled order restores cleanly on --no-seed runs
      const var24Inv = await prisma.inventoryItem.findUnique({ where: { variantId: 'var-1-24' } });
      if (var24Inv) {
        stockToRestore.push({ variantId: 'var-1-24', availableQty: var24Inv.availableQty });
      }

      // Customer A places a UPI gift order (never use seeded cart-validation fixture var-1-26)
      const upiRes = await ctxA.request.post(`${BASE}/api/orders`, {
        data: {
          items: [{ variantId: 'var-1-24', quantity: 1 }],
          customer: { name: 'Ananya PDF Owner', phone: `9845${suffix.slice(-6)}`, email: emailA },
          shippingAddress: {
            name: 'Ananya PDF Owner',
            phone: `9845${suffix.slice(-6)}`,
            email: emailA,
            addressLine1: '18 MG Road',
            city: 'Bengaluru',
            stateCode: '29',
            stateName: 'Karnataka',
            postalCode: '560001',
          },
          paymentMethod: 'UPI_MERCHANT_QR',
          giftWrap: true,
          giftMessage: 'Happy Wedding Anniversary!',
          hidePriceOnPackingSlip: true,
        },
      });
      expect(upiRes.status()).toBe(201);
      const upiJson = await upiRes.json();
      const upiOrderNum = upiJson.order.orderNumber as string;
      const upiGuestToken = (upiJson.guestAccessToken || '') as string;
      createdOrderNumbers.push(upiOrderNum);

      // Unpaid UPI order: PDF returns 409, default JSON returns 403
      const unpaidPdf = await ctxA.request.get(`${BASE}/api/orders/${upiOrderNum}/invoice?format=pdf`);
      expect(unpaidPdf.status()).toBe(409);
      const unpaidJson = await ctxA.request.get(`${BASE}/api/orders/${upiOrderNum}/invoice`);
      expect(unpaidJson.status()).toBe(403);

      // Gift slip works while active & authorized for owner
      const giftRes = await ctxA.request.get(`${BASE}/api/orders/${upiOrderNum}/invoice?format=pdf&type=gift`);
      expect(giftRes.status()).toBe(200);
      expect(giftRes.headers()['content-type']).toContain('application/pdf');
      expect(giftRes.headers()['content-disposition']).toContain(`NAVA-Gift-Slip-${upiOrderNum}.pdf`);
      expect(giftRes.headers()['cache-control']).toContain('no-store');
      const giftBytes = new Uint8Array(await giftRes.body());
      expect(Buffer.from(giftBytes.slice(0, 5)).toString('ascii')).toBe('%PDF-');

      // Security checks: Unauth 401, User B IDOR 403/401, TRACK_READ 403
      const unauthCtx = await browser.newContext();
      try {
        const unauthRes = await unauthCtx.request.get(`${BASE}/api/orders/${upiOrderNum}/invoice?format=pdf`);
        expect([401, 403]).toContain(unauthRes.status());
      } finally {
        await unauthCtx.close();
      }
      const idorRes = await ctxB.request.get(`${BASE}/api/orders/${upiOrderNum}/invoice?format=pdf`);
      expect([401, 403]).toContain(idorRes.status());

      // Mint TRACK_READ token directly to verify strict denial on PDF & Gift Slip
      const dbUpiOrder = await prisma.order.findUnique({ where: { orderNumber: upiOrderNum } });
      expect(dbUpiOrder).toBeTruthy();
      const cryptoMod = await import('node:crypto');
      const rawTrackTok = cryptoMod.randomBytes(32).toString('base64url');
      await prisma.guestOrderCapability.create({
        data: {
          orderId: dbUpiOrder!.id,
          tokenHash: cryptoMod.createHash('sha256').update(rawTrackTok).digest('hex'),
          scope: 'TRACK_READ',
          expiresAt: new Date(Date.now() + 3600_000),
        },
      });
      const trackCtx = await browser.newContext();
      try {
        const trackPdf = await trackCtx.request.get(`${BASE}/api/orders/${upiOrderNum}/invoice?format=pdf`, {
          headers: { 'x-guest-order-token': rawTrackTok },
        });
        expect([401, 403]).toContain(trackPdf.status());
        const trackGift = await trackCtx.request.get(
          `${BASE}/api/orders/${upiOrderNum}/invoice?format=pdf&type=gift`,
          { headers: { 'x-guest-order-token': rawTrackTok } }
        );
        expect([401, 403]).toContain(trackGift.status());
      } finally {
        await trackCtx.close();
      }

      // Admin verifies payment -> immutable ORDER_RECEIPT snapshot issued automatically
      const verifyUtr = `7788${suffix.slice(-8)}`;
      const verifyRes = await request.post(`${BASE}/api/admin/orders/${upiOrderNum}/verify-payment`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: { verifiedTransactionId: verifyUtr, amountPaise: dbUpiOrder!.totalPaise },
      });
      expect(verifyRes.status()).toBe(200);

      const issuedDocBefore = await prisma.orderDocument.findFirst({
        where: { orderId: dbUpiOrder!.id, documentType: 'ORDER_RECEIPT' },
      });
      expect(issuedDocBefore).toBeTruthy();
      expect(issuedDocBefore!.documentNumber).toBe(`RCPT-${upiOrderNum}`);
      const originalSnapJson = JSON.stringify(issuedDocBefore!.snapshotJson);

      // Rename product variant & change price AFTER issuance -> receipt snapshot MUST stay immutable
      const origItem = await prisma.orderItem.findFirst({ where: { orderId: dbUpiOrder!.id } });
      const origVariant = await prisma.productVariant.findUnique({ where: { id: origItem!.variantId } });
      if (origVariant) {
        createdVariantIdsToRestore.push({
          id: origVariant.id,
          title: origVariant.title,
          pricePaise: origVariant.pricePaise,
        });
        await prisma.productVariant.update({
          where: { id: origVariant.id },
          data: { title: 'MUTATED TITLE AFTER RECEIPT', pricePaise: origVariant.pricePaise + 99900 },
        });
      }

      // Download receipt PDF -> 200 application/pdf %PDF-
      const pdfRes = await ctxA.request.get(`${BASE}/api/orders/${upiOrderNum}/invoice?format=pdf`);
      expect(pdfRes.status()).toBe(200);
      expect(pdfRes.headers()['content-type']).toContain('application/pdf');
      expect(pdfRes.headers()['content-disposition']).toContain(`NAVA-Receipt-${upiOrderNum}.pdf`);
      expect(pdfRes.headers()['cache-control']).toContain('no-store');
      const pdfBytes = new Uint8Array(await pdfRes.body());
      expect(Buffer.from(pdfBytes.slice(0, 5)).toString('ascii')).toBe('%PDF-');

      const issuedDocAfter = await prisma.orderDocument.findUnique({ where: { id: issuedDocBefore!.id } });
      expect(JSON.stringify(issuedDocAfter!.snapshotJson)).toBe(originalSnapJson);
      expect(JSON.stringify(issuedDocAfter!.snapshotJson)).not.toContain('MUTATED TITLE AFTER RECEIPT');
      expect(JSON.stringify(issuedDocAfter!.snapshotJson)).not.toContain(verifyUtr);

      // Customer A UI buttons on /orders/[orderNumber] and /account/orders
      const pageA = await ctxA.newPage();
      await pageA.goto(`/orders/${upiOrderNum}`);
      await expect(pageA.locator('[data-testid="download-receipt-pdf-btn"]')).toBeVisible({ timeout: 10000 });
      await expect(pageA.locator('[data-testid="download-gift-slip-pdf-btn"]')).toBeVisible();
      await expect(pageA.locator('body')).toContainText('Your receipt is ready and will be sent to your email.');
      expect(findCopyGuardViolations(await pageA.locator('[data-testid="download-receipt-pdf-btn"]').innerText())).toEqual([]);

      await pageA.goto('/account/orders');
      await expect(pageA.locator(`[data-testid="download-receipt-pdf-btn-${upiOrderNum}"]`)).toBeVisible({
        timeout: 10000,
      });
      await expect(pageA.locator(`[data-testid="download-gift-slip-pdf-btn-${upiOrderNum}"]`)).toBeVisible();

      // Cancel verified order as admin -> CREDIT_NOTE issued, original ORDER_RECEIPT untouched
      const cancelRes = await request.patch(`${BASE}/api/admin/orders/${upiOrderNum}`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: { status: 'CANCELLED', reason: 'E2E cancellation credit note verification' },
      });
      expect(cancelRes.status()).toBe(200);
      const creditNoteDoc = await prisma.orderDocument.findFirst({
        where: { orderId: dbUpiOrder!.id, documentType: 'CREDIT_NOTE' },
      });
      expect(creditNoteDoc).toBeTruthy();
      expect(creditNoteDoc!.parentDocumentId).toBe(issuedDocBefore!.id);
      const parentStillIntact = await prisma.orderDocument.findUnique({ where: { id: issuedDocBefore!.id } });
      expect(parentStillIntact!.status).toBe('ISSUED');
      expect(JSON.stringify(parentStillIntact!.snapshotJson)).toBe(originalSnapJson);

      const cnPdfRes = await ctxA.request.get(
        `${BASE}/api/orders/${upiOrderNum}/invoice?format=pdf&type=credit-note`
      );
      expect(cnPdfRes.status()).toBe(200);
      expect(cnPdfRes.headers()['content-type']).toContain('application/pdf');
      expect(cnPdfRes.headers()['content-disposition']).toContain(`NAVA-Credit-Note-${upiOrderNum}.pdf`);

      // Admin UI /admin/orders/[id] shows download buttons & Issued Documents card (no banned copy)
      await page.context().addCookies([
        { name: 'nava_admin_session', value: adminCookie, url: BASE },
      ]);
      await page.goto(`/admin/orders/${dbUpiOrder!.id}`);
      const adminMain = page.getByRole('main');
      await expect(adminMain.locator('[data-testid="admin-download-receipt-pdf-btn"]')).toBeVisible({
        timeout: 10000,
      });
      await expect(adminMain.locator('[data-testid="admin-issued-documents-card"]')).toBeVisible();
      await expect(adminMain.locator('[data-testid="admin-issued-documents-card"]')).toContainText('Credit Note');
      const adminDocText = await adminMain.locator('[data-testid="admin-issued-documents-card"]').innerText();
      expect(findCopyGuardViolations(adminDocText)).toEqual([]);

      // Admin Settings Gifting tab shows new Order Receipts & Tax Invoices card
      await page.goto('/admin/settings');
      await adminMain.locator('[data-testid="settings-tab-gifting"]').click();
      await expect(adminMain.locator('[data-testid="admin-receipt-tax-settings-card"]')).toBeVisible({
        timeout: 10000,
      });
      await expect(adminMain.locator('[data-testid="settings-tax-invoice-ca-confirmed"]')).not.toBeChecked();

      // Server guard rejects "Tax Invoice" title when Regular GST + CA confirmation are not enabled
      const rejectTitleRes = await request.patch(`${BASE}/api/admin/settings`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: { receiptLegalTitle: 'Tax Invoice' },
      });
      expect([400, 422]).toContain(rejectTitleRes.status());

      // COD order: 409 before dispatch -> 200 PDF after dispatch (using CA-confirmed Tax Invoice numbering check, then restored)
      const codRes = await ctxA.request.post(`${BASE}/api/orders`, {
        data: {
          items: [{ variantId: 'var-1-24', quantity: 1 }],
          customer: { name: 'Ananya COD Test', phone: `9844${suffix.slice(-6)}`, email: emailA },
          shippingAddress: {
            name: 'Ananya COD Test',
            phone: `9844${suffix.slice(-6)}`,
            email: emailA,
            addressLine1: '21 Church Street',
            city: 'Bengaluru',
            stateCode: '29',
            stateName: 'Karnataka',
            postalCode: '560001',
          },
          paymentMethod: 'COD',
        },
      });
      expect(codRes.status()).toBe(201);
      const codJson = await codRes.json();
      const codOrderNum = codJson.order.orderNumber as string;
      createdOrderNumbers.push(codOrderNum);

      const codEarlyPdf = await ctxA.request.get(`${BASE}/api/orders/${codOrderNum}/invoice?format=pdf`);
      expect(codEarlyPdf.status()).toBe(409);

      const enableTaxRes = await request.patch(`${BASE}/api/admin/settings`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: {
          gstStatus: 'regular',
          studioGstin: '29ABCDE1234F1Z5',
          taxInvoiceCaConfirmed: true,
        },
      });
      expect(enableTaxRes.status()).toBe(200);
      try {
        const procRes = await request.patch(`${BASE}/api/admin/orders/${codOrderNum}`, {
          headers: { Cookie: `nava_admin_session=${adminCookie}` },
          data: { status: 'PROCESSING' },
        });
        expect(procRes.status()).toBe(200);
        const shipRes = await request.patch(`${BASE}/api/admin/orders/${codOrderNum}`, {
          headers: { Cookie: `nava_admin_session=${adminCookie}` },
          data: { status: 'SHIPPED', courierAwb: `AWB-${suffix}` },
        });
        expect(shipRes.status()).toBe(200);

        const codTaxDoc = await prisma.orderDocument.findFirst({
          where: { orderNumber: codOrderNum, documentType: 'TAX_INVOICE' },
        });
        expect(codTaxDoc).toBeTruthy();
        expect(codTaxDoc!.documentNumber).toMatch(/^NV\d{4}\/\d{5}$/);
        expect(codTaxDoc!.documentNumber.length).toBeLessThanOrEqual(16);

        const codDispatchedPdf = await ctxA.request.get(
          `${BASE}/api/orders/${codOrderNum}/invoice?format=pdf`
        );
        expect(codDispatchedPdf.status()).toBe(200);
        expect(codDispatchedPdf.headers()['content-type']).toContain('application/pdf');
        expect(codDispatchedPdf.headers()['content-disposition']).toContain(`NAVA-Tax-Invoice-${codOrderNum}.pdf`);
        const codBytes = new Uint8Array(await codDispatchedPdf.body());
        expect(Buffer.from(codBytes.slice(0, 5)).toString('ascii')).toBe('%PDF-');
      } finally {
        await request.patch(`${BASE}/api/admin/settings`, {
          headers: { Cookie: `nava_admin_session=${adminCookie}` },
          data: {
            gstStatus: (savedSettingsSnapshot?.gstStatus as string) || 'none',
            studioGstin: (savedSettingsSnapshot?.studioGstin as string) || '',
            taxInvoiceCaConfirmed: false,
            receiptLegalTitle: (savedSettingsSnapshot?.receiptLegalTitle as string) || 'Order Receipt',
          },
        });
      }

      // Ensure guest token wasn't accidentally exposed in JSON response
      if (upiGuestToken) {
        const upiInvJson = await (await ctxA.request.get(`${BASE}/api/orders/${upiOrderNum}/invoice`)).json();
        expect(JSON.stringify(upiInvJson)).not.toContain(upiGuestToken);
      }
      await pageA.close();
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });
});
