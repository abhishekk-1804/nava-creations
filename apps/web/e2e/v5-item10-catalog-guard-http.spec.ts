import { test, expect, type APIRequestContext } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import http from 'node:http';
import { createProductTestToken } from '../lib/test-product-link';
import { cleanupTestProducts } from './helpers/cleanup';

const BASE = 'http://127.0.0.1:3000';

interface RawHttpResult {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function rawHttpGet(
  reqPath: string,
  headers: Record<string, string> = {}
): Promise<RawHttpResult> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 3000,
        method: 'GET',
        path: reqPath,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function getAdminCookieHeader(request: APIRequestContext): Promise<string> {
  const res = await request.post(`${BASE}/api/admin/auth`, {
    data: {
      email: 'admin@nava-creations.internal',
      password: 'Admin@Nava2026!',
    },
  });
  expect(res.status()).toBe(200);
  const setCookie = res.headers()['set-cookie'] || '';
  const match = setCookie.match(/nava_admin_session=([^;]+)/);
  expect(match?.[1]).toBeTruthy();
  return `nava_admin_session=${match![1]}`;
}

test.describe('Item 10 — HTTP Catalog Guard, Cache Invalidation, Fail-Closed 503 & Rate-Limit Certification', () => {
  test('1. Missing 404, archived 410, draft/unlisted 404, published 200 (0 warm DB queries + cacheable), old slug 308 Host preservation, malformed % 404, and preview noindex', async ({
    request,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(3).toString('hex');
    const draftSlug = `zz-test-i10-draft-${hex}`;
    const unlistedSlug = `zz-test-i10-future-${hex}`;
    const archSlug = `zz-test-i10-arch-${hex}`;
    const targetSlug = `zz-test-i10-target-${hex}`;
    const oldSlug = `zz-test-i10-old-${hex}`;
    const draftColSlug = `zz-test-i10-col-${hex}`;
    const createdProductIds: string[] = [];
    let draftColId = '';

    try {
      const cat = await prisma.category.findFirst({ where: { isActive: true } });
      expect(cat).toBeTruthy();

      const [draftProd, unlistedProd, archProd, targetProd, draftCol] = await Promise.all([
        prisma.product.create({
          data: {
            name: `zz-test-Item10 Draft ${hex}`,
            slug: draftSlug,
            sku: `SKU-I10D-${hex}`,
            pricePaise: 149900,
            categoryId: cat!.id,
            status: 'DRAFT',
            isAvailable: true,
            images: { create: [{ url: '/branding/sample-chuda-1.jpg', isPrimary: true, displayOrder: 0 }] },
          },
        }),
        prisma.product.create({
          data: {
            name: `zz-test-Item10 Unlisted ${hex}`,
            slug: unlistedSlug,
            sku: `SKU-I10U-${hex}`,
            pricePaise: 159900,
            categoryId: cat!.id,
            status: 'PUBLISHED',
            publishAt: new Date(Date.now() + 3600_000),
            isAvailable: true,
            images: { create: [{ url: '/branding/sample-chuda-1.jpg', isPrimary: true, displayOrder: 0 }] },
          },
        }),
        prisma.product.create({
          data: {
            name: `zz-test-Item10 Archived ${hex}`,
            slug: archSlug,
            sku: `SKU-I10A-${hex}`,
            pricePaise: 169900,
            categoryId: cat!.id,
            status: 'ARCHIVED',
            archivedAt: new Date(),
            isAvailable: false,
            images: { create: [{ url: '/branding/sample-chuda-1.jpg', isPrimary: true, displayOrder: 0 }] },
          },
        }),
        prisma.product.create({
          data: {
            name: `zz-test-Item10 Target ${hex}`,
            slug: targetSlug,
            sku: `SKU-I10T-${hex}`,
            pricePaise: 189900,
            categoryId: cat!.id,
            status: 'PUBLISHED',
            isAvailable: true,
            images: { create: [{ url: '/branding/sample-chuda-1.jpg', isPrimary: true, displayOrder: 0 }] },
          },
        }),
        prisma.collection.create({
          data: {
            name: `zz-test-Item10 Draft Col ${hex}`,
            slug: draftColSlug,
            description: 'Item 10 draft collection',
            status: 'DRAFT',
            displayOrder: 999,
          },
        }),
      ]);

      createdProductIds.push(draftProd.id, unlistedProd.id, archProd.id, targetProd.id);
      draftColId = draftCol.id;

      await prisma.slugRedirect.create({
        data: {
          oldSlug,
          newSlug: targetSlug,
          productId: targetProd.id,
        },
      });

      // A. Missing product & collection -> 404 + no-store + noindex
      const missProd = await request.get(`${BASE}/products/zz-missing-i10-${hex}`, {
        headers: { 'x-forwarded-for': '198.51.100.201' },
      });
      expect(missProd.status()).toBe(404);
      expect(missProd.headers()['cache-control'] || '').toContain('no-store');
      expect(missProd.headers()['x-robots-tag'] || '').toContain('noindex');

      const missCol = await request.get(`${BASE}/collections/zz-missing-col-${hex}`, {
        headers: { 'x-forwarded-for': '198.51.100.201' },
      });
      expect(missCol.status()).toBe(404);
      expect(missCol.headers()['cache-control'] || '').toContain('no-store');

      // B. Archived -> 410 + no-store
      const archRes = await request.get(`${BASE}/products/${archSlug}`);
      expect(archRes.status()).toBe(410);
      expect(archRes.headers()['cache-control'] || '').toContain('no-store');
      expect(archRes.headers()['x-robots-tag'] || '').toContain('noindex');

      // C. Draft & unlisted without token -> 404 + no-store
      for (const pathSegment of [
        `/products/${draftSlug}`,
        `/products/${unlistedSlug}`,
        `/collections/${draftColSlug}`,
      ]) {
        const res = await request.get(`${BASE}${pathSegment}`, {
          headers: { 'x-forwarded-for': '198.51.100.202' },
        });
        expect(res.status()).toBe(404);
        expect(res.headers()['cache-control'] || '').toContain('no-store');
      }

      // D. Published -> 200, cacheable (not no-store), cold 1 DB query then warm 0 middleware DB queries
      const pubCold = await request.get(`${BASE}/products/${targetSlug}`);
      expect(pubCold.status()).toBe(200);
      expect(pubCold.headers()['x-catalog-guard-cache']).toBe('MISS');
      expect(Number(pubCold.headers()['x-catalog-guard-db-queries'])).toBeGreaterThanOrEqual(1);

      const pubWarm = await request.get(`${BASE}/products/${targetSlug}`);
      expect(pubWarm.status()).toBe(200);
      expect(pubWarm.headers()['x-catalog-guard-cache']).toBe('HIT');
      expect(pubWarm.headers()['x-catalog-guard-db-queries']).toBe('0');
      const pubCacheCtrl = pubWarm.headers()['cache-control'] || '';
      expect(pubCacheCtrl).not.toContain('no-store');
      expect(pubCacheCtrl).toMatch(/(s-maxage|max-age)=\d+/i);

      const pubBypass = await request.get(`${BASE}/products/${targetSlug}`, {
        headers: { 'x-nava-test-cache-bypass': '1' },
      });
      expect(pubBypass.status()).toBe(200);
      expect(pubBypass.headers()['x-catalog-guard-cache']).toBe('MISS');
      expect(Number(pubBypass.headers()['x-catalog-guard-db-queries'])).toBeGreaterThanOrEqual(1);

      // E. Old slug -> 308 redirect preserving incoming Host / X-Forwarded-Host
      const redirHost = await rawHttpGet(`/products/${oldSlug}`, {
        Host: 'shop.navatest.in',
      });
      expect(redirHost.status).toBe(308);
      expect(String(redirHost.headers['location'] || '')).toBe(
        `http://shop.navatest.in/products/${targetSlug}`
      );

      const redirProxy = await rawHttpGet(`/products/${oldSlug}`, {
        Host: '127.0.0.1:3000',
        'X-Forwarded-Host': 'edge.navacreations.com',
        'X-Forwarded-Proto': 'https',
      });
      expect(redirProxy.status).toBe(308);
      expect(String(redirProxy.headers['location'] || '')).toBe(
        `https://edge.navacreations.com/products/${targetSlug}`
      );

      // F. Malformed percent encoding -> true 404 (never 500) + no-store
      for (const badPath of [
        '/products/%E0%A4%A',
        '/collections/%ZZ',
        '/products/preview/%E0%A4%A',
        '/categories/%E0%A4%A',
      ]) {
        const badRes = await rawHttpGet(badPath, { 'x-forwarded-for': '198.51.100.203' });
        expect(badRes.status).toBe(404);
        expect(String(badRes.headers['cache-control'] || '')).toContain('no-store');
      }

      // G. /products/preview/* live handling + noindex
      const livePreview = await rawHttpGet('/products/preview/ruby-jadau-bridal-chuda', {
        Host: 'preview-check.navatest.in',
      });
      expect(livePreview.status).toBe(308);
      expect(String(livePreview.headers['location'] || '')).toBe(
        'http://preview-check.navatest.in/products/ruby-jadau-bridal-chuda'
      );
      expect(String(livePreview.headers['x-robots-tag'] || '')).toContain('noindex');
      expect(String(livePreview.headers['cache-control'] || '')).toContain('no-store');

      const previewToken = createProductTestToken(draftSlug);
      const draftPreview = await rawHttpGet(
        `/products/preview/${encodeURIComponent(draftSlug)}?testToken=${encodeURIComponent(previewToken)}`
      );
      expect(draftPreview.status).toBe(200);
      expect(String(draftPreview.headers['x-robots-tag'] || '')).toContain('noindex');
      expect(String(draftPreview.headers['cache-control'] || '')).toContain('no-store');

      const draftPreviewUnauth = await rawHttpGet(`/products/preview/${encodeURIComponent(draftSlug)}`);
      expect(draftPreviewUnauth.status).toBe(404);
      expect(String(draftPreviewUnauth.headers['cache-control'] || '')).toContain('no-store');

      // H. Preview endpoint rate-limiting even when draft slug is already warm-cached in guard
      const previewFloodIp = `198.51.100.${190 + ((crypto.randomBytes(1)[0] ?? 1) % 50)}`;
      let sawPreviewRateLimit = false;
      for (let i = 0; i < 34; i++) {
        const r = await rawHttpGet(`/products/preview/${encodeURIComponent(draftSlug)}?testToken=bad-${i}`, {
          'x-forwarded-for': previewFloodIp,
        });
        if (r.status === 429) {
          sawPreviewRateLimit = true;
          expect(String(r.headers['cache-control'] || '')).toContain('no-store');
          expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
          break;
        }
        expect(r.status).toBe(404);
      }
      expect(sawPreviewRateLimit).toBe(true);
    } finally {
      await cleanupTestProducts(createdProductIds);
      if (draftColId) {
        await prisma.collection.deleteMany({ where: { id: draftColId } }).catch(() => undefined);
      }
      await prisma.$disconnect();
    }
  });

  test('2. Simulated DB failure returns 503 + Retry-After + no-store (never 404); per-IP miss flood hits 429 without blocking published hits; live edit & archive invalidate guard immediately', async ({
    request,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(3).toString('hex');
    const liveSlug = `zz-test-i10-live-${hex}`;
    let liveProductId = '';

    try {
      // Warm published slug before simulating a cache-bypassed transient DB error
      const preWarm = await request.get(`${BASE}/products/ruby-jadau-bridal-chuda`);
      expect(preWarm.status()).toBe(200);

      // A. Simulated DB failure on published product & collection -> 503 + Retry-After + no-store (never 404)
      for (const path of ['/products/ruby-jadau-bridal-chuda', '/collections/bridal-edit-2026']) {
        const failRes = await request.get(`${BASE}${path}`, {
          headers: {
            'x-nava-test-cache-bypass': '1',
            'x-nava-test-simulate-db-error': '1',
          },
        });
        expect(failRes.status()).toBe(503);
        expect(failRes.headers()['cache-control'] || '').toContain('no-store');
        expect(failRes.headers()['x-robots-tag'] || '').toContain('noindex');
        const retryAfter = Number(failRes.headers()['retry-after']);
        expect(Number.isFinite(retryAfter) && retryAfter > 0).toBe(true);
      }

      // Confirm published product returns 200 right after transient failure clears and warms cache
      const recoverRes = await request.get(`${BASE}/products/ruby-jadau-bridal-chuda`);
      expect(recoverRes.status()).toBe(200);
      expect(recoverRes.headers()['x-catalog-guard-cache']).toBe('HIT');
      expect(recoverRes.headers()['x-catalog-guard-db-queries']).toBe('0');

      // B. Per-IP miss rate limit -> >60 random misses return 429 + Retry-After + no-store while warm published still returns 200
      const floodIp = `198.51.100.${110 + ((crypto.randomBytes(1)[0] ?? 1) % 80)}`;
      let sawRateLimit = false;
      for (let i = 0; i < 66; i++) {
        const missRes = await request.get(`${BASE}/products/zz-flood-${hex}-${i}`, {
          headers: { 'x-forwarded-for': floodIp },
        });
        if (missRes.status() === 429) {
          sawRateLimit = true;
          expect(missRes.headers()['cache-control'] || '').toContain('no-store');
          expect(missRes.headers()['x-robots-tag'] || '').toContain('noindex');
          expect(missRes.headers()['x-catalog-guard-cache']).toBe('RATE_LIMITED');
          const retrySec = Number(missRes.headers()['retry-after']);
          expect(Number.isFinite(retrySec) && retrySec > 0).toBe(true);
          break;
        }
        expect(missRes.status()).toBe(404);
      }
      expect(sawRateLimit).toBe(true);

      // Warm published product still succeeds with 200 and 0 DB queries even from the miss-throttled IP
      const validDuringFlood = await request.get(`${BASE}/products/ruby-jadau-bridal-chuda`, {
        headers: { 'x-forwarded-for': floodIp },
      });
      expect(validDuringFlood.status()).toBe(200);
      expect(validDuringFlood.headers()['x-catalog-guard-cache']).toBe('HIT');
      expect(validDuringFlood.headers()['x-catalog-guard-db-queries']).toBe('0');

      // C. Live price edit without restart + immediate live archive invalidation (without waiting 45s TTL)
      const cat = await prisma.category.findFirst({ where: { isActive: true } });
      expect(cat).toBeTruthy();

      const adminCookie = await getAdminCookieHeader(request);
      const createRes = await request.post(`${BASE}/api/admin/catalog/products`, {
        headers: { Cookie: adminCookie },
        data: {
          name: `zz-test-Item10 Live ${hex}`,
          slug: liveSlug,
          pricePaise: 111100,
          categoryId: cat!.id,
          status: 'PUBLISHED',
          images: [{ url: '/branding/sample-chuda-1.jpg', isPrimary: true }],
          variants: [
            {
              sku: `SKU-I10L-${hex}`,
              title: 'Size 2.4',
              size: '2.4',
              pricePaise: 111100,
              mrpPaise: 111100,
              initialStock: 8,
            },
          ],
        },
      });
      expect(createRes.status()).toBe(201);
      liveProductId = (await createRes.json()).product.id;

      // First hit renders initial price, second hit is warm cache (0 DB queries)
      const liveFirst = await request.get(`${BASE}/products/${liveSlug}`);
      expect(liveFirst.status()).toBe(200);
      expect(await liveFirst.text()).toContain('1,111');

      const liveWarm = await request.get(`${BASE}/products/${liveSlug}`);
      expect(liveWarm.status()).toBe(200);
      expect(liveWarm.headers()['x-catalog-guard-cache']).toBe('HIT');
      expect(liveWarm.headers()['x-catalog-guard-db-queries']).toBe('0');

      // Admin updates price without restarting server
      const priceUpdateRes = await request.put(`${BASE}/api/admin/catalog/products/${liveProductId}`, {
        headers: { Cookie: adminCookie },
        data: { pricePaise: 245000 },
      });
      expect(priceUpdateRes.status()).toBe(200);

      const afterPriceEdit = await request.get(`${BASE}/products/${liveSlug}`);
      expect(afterPriceEdit.status()).toBe(200);
      const updatedBody = await afterPriceEdit.text();
      expect(updatedBody).toContain('2,450');

      // Ensure guard cache is warm again before archiving
      const warmBeforeArchive = await request.get(`${BASE}/products/${liveSlug}`);
      expect(warmBeforeArchive.status()).toBe(200);
      expect(warmBeforeArchive.headers()['x-catalog-guard-cache']).toBe('HIT');
      expect(warmBeforeArchive.headers()['x-catalog-guard-db-queries']).toBe('0');

      // Admin archives product -> guard cache invalidated immediately -> very next request is 410 (no 45s TTL wait!)
      const archiveRes = await request.delete(`${BASE}/api/admin/catalog/products/${liveProductId}`, {
        headers: { Cookie: adminCookie },
      });
      expect(archiveRes.status()).toBe(200);

      const afterArchive = await request.get(`${BASE}/products/${liveSlug}`);
      expect(afterArchive.status()).toBe(410);
      expect(afterArchive.headers()['cache-control'] || '').toContain('no-store');
    } finally {
      if (liveProductId) {
        await cleanupTestProducts([liveProductId]);
      }
      await prisma.$disconnect();
    }
  });
});
