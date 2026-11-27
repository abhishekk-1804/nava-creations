import { test, expect } from '@playwright/test';
import {
  computeBayesianRating,
  computeGenuineDiscountPercent,
  computeRecommendedScore,
  computeSearchMatchScore,
  expandSearchTerms,
  sortCatalogProducts,
} from '../lib/catalog-ranking';

const ADMIN_SECRET =
  process.env.ADMIN_AUTH_SECRET ||
  'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';

test.describe('NAVA V3 Section 1 — Honest Catalog Ranking, Synonym Search & Admin Genuine MRP', () => {
  test('1. Unit: genuine discount, Bayesian threshold, name>description relevance, synonyms & stable tie-breaker', () => {
    // Non-genuine MRP gives 0% discount even with high compareAtPricePaise
    expect(computeGenuineDiscountPercent(100000, 300000, false)).toBe(0);
    expect(computeGenuineDiscountPercent(150000, 200000, true)).toBe(25);

    // Bayesian rating hides badge below minReviewsForBadge (default 3)
    expect(computeBayesianRating(5, 0, 3)).toEqual({ bayesianScore: 0, showBadge: false });
    expect(computeBayesianRating(5, 1, 3)).toEqual({ bayesianScore: 0, showBadge: false });
    expect(computeBayesianRating(5, 2, 3)).toEqual({ bayesianScore: 0, showBadge: false });

    const threeFiveStar = computeBayesianRating(5, 3, 3);
    expect(threeFiveStar.showBadge).toBe(true);
    // Pulled toward prior mean (4.2) with m=5 -> (5*4.2 + 3*5)/8 = 4.5
    expect(threeFiveStar.bayesianScore).toBeCloseTo(4.5, 2);

    const fiftyFiveStar = computeBayesianRating(5, 50, 3);
    expect(fiftyFiveStar.bayesianScore).toBeGreaterThan(threeFiveStar.bayesianScore);

    // Search synonym expansion
    const tamboolam = expandSearchTerms('tamboolam');
    expect(tamboolam.expandedTerms).toEqual(
      expect.arrayContaining(['tamboolam', 'return gift', 'favours'])
    );
    const chooda = expandSearchTerms('chooda');
    expect(chooda.expandedTerms).toContain('chuda');

    // Name match strictly outranks description-only hit
    const nameMatchProd = {
      id: 'p-name',
      slug: 'royal-silk-thread-kada',
      name: 'Royal Silk Thread Kada',
      description: 'Handcrafted heirloom bangle.',
      pricePaise: 149900,
      compareAtPricePaise: 199900,
      isGenuineMrp: false,
      isFeatured: false,
      createdAt: '2026-10-01T00:00:00.000Z',
    };
    const descOnlyProd = {
      id: 'p-desc',
      slug: 'gold-atelier-box',
      name: 'Gold Atelier Box',
      description: 'Pairs wonderfully with Silk Thread bangles for festive days.',
      pricePaise: 149900,
      compareAtPricePaise: 199900,
      isGenuineMrp: false,
      isFeatured: false,
      createdAt: '2026-10-01T00:00:00.000Z',
    };
    expect(computeSearchMatchScore(nameMatchProd, 'silk thread')).toBeGreaterThan(
      computeSearchMatchScore(descOnlyProd, 'silk thread')
    );

    // Best Deals puts genuine discount above fake inflated MRP, and stable tie-breaker preserves deterministic order
    const nowMs = new Date('2026-11-25T00:00:00.000Z').getTime();
    const fakeHugeMrp = {
      id: 'id-a',
      slug: 'fake-inflated-mrp-item',
      name: 'Fake Inflated MRP Item',
      pricePaise: 100000,
      compareAtPricePaise: 500000,
      isGenuineMrp: false,
      isFeatured: true,
      averageRating: 5,
      rawVerifiedAverageRating: 5,
      ratingCount: 1, // Below threshold!
      verifiedReviewCount: 1,
      createdAt: '2026-11-24T00:00:00.000Z',
    };
    const genuineDeal = {
      id: 'id-b',
      slug: 'genuine-discount-item',
      name: 'Genuine Discount Item',
      pricePaise: 160000,
      compareAtPricePaise: 200000,
      isGenuineMrp: true,
      isFeatured: false,
      averageRating: 4.8,
      rawVerifiedAverageRating: 4.8,
      ratingCount: 5,
      verifiedReviewCount: 5,
      createdAt: '2026-11-20T00:00:00.000Z',
    };
    const inputList = [fakeHugeMrp, genuineDeal];
    const bestDeals = sortCatalogProducts(inputList, { sort: 'best-deals', nowMs });
    // Non-mutating check
    expect(inputList[0]?.id).toBe('id-a');
    expect(bestDeals.map((p) => p.id)).toEqual(['id-b', 'id-a']);

    // Top-rated ignores un-thresholded 5.0 from 1 review
    const topRated = sortCatalogProducts(inputList, { sort: 'top-rated', nowMs });
    expect(topRated.map((p) => p.id)).toEqual(['id-b', 'id-a']);

    // Recommended score weights genuinely higher for verified + genuine discount
    expect(computeRecommendedScore(genuineDeal, nowMs, 3)).toBeGreaterThan(
      computeRecommendedScore({ ...fakeHugeMrp, isFeatured: false }, nowMs, 3)
    );
  });

  test('2. Storefront default sort is Recommended, server pagination is disjoint, and synonym search matches Indian terms', async ({
    page,
    request,
  }) => {
    await page.goto('/shop');
    await expect(page.locator('[data-testid="shop-sort-select"]')).toHaveValue('recommended');

    // Disjoint deterministic pagination via API
    const p1Res = await request.get('/api/catalog/products?sort=recommended&page=1&limit=4');
    const p2Res = await request.get('/api/catalog/products?sort=recommended&page=2&limit=4');
    expect(p1Res.ok()).toBeTruthy();
    expect(p2Res.ok()).toBeTruthy();
    const p1 = await p1Res.json();
    const p2 = await p2Res.json();

    expect(p1.items.length).toBeGreaterThan(0);
    if (p1.total > 4) {
      const ids1 = new Set(p1.items.map((x: any) => x.id));
      for (const item of p2.items) {
        expect(ids1.has(item.id)).toBe(false);
      }
      expect(p1.total).toBe(p2.total);
    }

    // Synonym searches: tamboolam -> Return Gifts / Favours, chooda -> Chuda, resham -> silk thread
    await page.goto('/shop?search=tamboolam');
    await expect(page.locator('main article').first()).toBeVisible({ timeout: 10000 });

    await page.goto('/shop?search=chooda');
    await expect(page.locator('main')).toContainText(/Chuda/i);

    await page.goto('/shop?search=resham');
    await expect(page.locator('main')).toContainText(/Silk Thread/i);

    // Empty search shows helpful suggestions, WhatsApp inquiry, and Quote links
    await page.goto('/shop?search=xyznonexistentpiece999');
    await expect(page.locator('[data-testid="shop-empty-state"]')).toBeVisible();
    await expect(page.locator('[data-testid="shop-empty-suggestions"] a').first()).toBeVisible();
    await expect(page.locator('[data-testid="shop-empty-whatsapp"]')).toHaveAttribute('href', /wa\.me|whatsapp/i);
    await expect(page.locator('[data-testid="shop-empty-quote"]')).toHaveAttribute('href', /\/contact|\/corporate-gifting/);
  });

  test('3. Non-genuine MRP hides strike-through/Save% and Admin MRP is genuine toggle enables Best Deals sorting', async ({
    page,
    request,
    context,
  }) => {
    // Seeded catalog starts with isGenuineMrp=false -> no fake "% Off" or "Save %" badges
    await page.goto('/shop');
    await expect(page.locator('main article').first()).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/% Off\s*•\s*Save/i);

    await page.goto('/products/regal-kundan-bridal-chuda-kada-set');
    await expect(page.locator('main')).not.toContainText(/Save \d+%/i);

    // Sign in as Admin and toggle "MRP is genuine" on a product with compareAtPricePaise > pricePaise
    const authRes = await request.post('/api/admin/auth', { data: { token: ADMIN_SECRET } });
    expect(authRes.ok()).toBeTruthy();
    const setCookie = authRes.headers()['set-cookie'];
    const match = setCookie?.match(/nava_admin_session=([^;]+)/);
    expect(match?.[1]).toBeTruthy();
    await context.addCookies([
      {
        name: 'nava_admin_session',
        value: match?.[1] || '',
        domain: '127.0.0.1',
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);

    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient();
    const target = await prisma.product.findUnique({
      where: { slug: 'regal-kundan-bridal-chuda-kada-set' },
      select: { id: true, name: true, pricePaise: true, compareAtPricePaise: true, isGenuineMrp: true },
    });
    expect(target).toBeTruthy();

    try {
      await page.goto(`/admin/products/${target.id}`);
      const checkbox = page.locator('main [data-testid="admin-is-genuine-mrp"]');
      await expect(checkbox).toBeVisible({ timeout: 10000 });
      await checkbox.check();
      await page.getByRole('button', { name: /Update Piece Details/i }).click();
      await expect(page.locator('text=Product updated successfully')).toBeVisible({ timeout: 10000 });

      // Now PDP & Shop Best Deals show genuine discount badge
      await page.goto('/products/regal-kundan-bridal-chuda-kada-set');
      await expect(page.locator('main')).toContainText(/Save \d+%/i);

      await page.goto('/shop?sort=best-deals');
      const firstCardText = await page.locator('main article').first().textContent();
      expect(firstCardText).toContain('Regal Kundan');
      expect(firstCardText).toMatch(/% Off/i);
    } finally {
      await prisma.product.update({
        where: { id: target.id },
        data: { isGenuineMrp: Boolean(target.isGenuineMrp) },
      });
      await prisma.$disconnect();
    }
  });
});
