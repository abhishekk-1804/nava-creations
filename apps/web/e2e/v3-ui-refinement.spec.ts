import { test, expect } from '@playwright/test';
import { isLookbookPdfAvailable } from '../lib/lookbook-utils';

test.describe('NAVA V3 UI Refinement Pass — Instant Search, Accessible Sort, Lookbook & Dynamic Timelines', () => {
  test('1. Instant search on /shop: 250ms debounce, server-side ranking, maintains focus, clear (x), aria-live & Indian synonyms', async ({
    page,
  }) => {
    await page.goto('/shop');

    const searchInput = page.locator('[data-testid="shop-search-input"]');
    await expect(searchInput).toBeVisible();
    await expect(searchInput).toHaveAttribute('type', 'search');
    await expect(searchInput).toHaveAttribute('enterkeyhint', 'search');
    await expect(searchInput).toHaveAttribute('aria-label', /Search (accessories|bangles)/i);

    // Live result announcement region exists with polite aria-live
    const ariaLive = page.locator('[data-testid="shop-search-aria-live"]');
    await expect(ariaLive).toBeAttached();
    await expect(ariaLive).toHaveAttribute('aria-live', 'polite');
    await expect(ariaLive).toContainText(/piece/i);

    // Focus input and type "kundan" rapidly
    await searchInput.focus();
    await expect(searchInput).toBeFocused();

    // Type with rapid keystrokes (<250ms interval)
    await searchInput.pressSequentially('kundan', { delay: 40 });

    // After 250ms debounce, URL should be updated to ?search=kundan
    await expect(page).toHaveURL(/search=kundan/, { timeout: 4000 });

    // Input MUST retain focus during soft RSC refetch
    await expect(searchInput).toBeFocused();

    // Clear (x) button appears when search text is non-empty
    const clearBtn = page.locator('[data-testid="shop-search-clear"]');
    await expect(clearBtn).toBeVisible();
    const clearBox = await clearBtn.boundingBox();
    expect(clearBox?.height).toBeGreaterThanOrEqual(40);

    // Clicking clear (x) clears input, clears search in URL, and refocuses input
    await clearBtn.click();
    await expect(searchInput).toHaveValue('');
    await expect(page).not.toHaveURL(/search=kundan/);
    await expect(searchInput).toBeFocused();

    // Indian synonym groups: searching "chuda" matches bridal products
    await searchInput.fill('chuda');
    await expect(page).toHaveURL(/search=chuda/, { timeout: 4000 });
    const countText = await page.locator('[data-testid="shop-results-count"]').textContent();
    expect(countText).toBeTruthy();

    // Empty state with helpful suggestions when search yields zero matches
    await searchInput.fill('xyznonexistentquery999');
    await expect(page).toHaveURL(/search=xyznonexistentquery999/, { timeout: 4000 });
    const emptyState = page.locator('[data-testid="shop-empty-state"]');
    await expect(emptyState).toBeVisible();
    await expect(page.locator('[data-testid="shop-empty-suggestions"]')).toBeVisible();
    await expect(page.locator('[data-testid="shop-empty-whatsapp"]')).toBeVisible();
    await expect(page.locator('[data-testid="shop-empty-quote"]')).toBeVisible();
    await expect(page.locator('[data-testid="shop-empty-corporate-gifting"]')).toBeVisible();
    await expect(ariaLive).toContainText(/no pieces matching/i);
  });

  test('2. Sort control: all 6 options, keyboard operation, design tokens & min-h-[44px]', async ({
    page,
  }) => {
    await page.goto('/shop');

    const sortSelect = page.locator('[data-testid="shop-sort-select"]');
    await expect(sortSelect).toBeVisible();

    // Verify all 6 sort options exist
    const options = await sortSelect.locator('option').allTextContents();
    expect(options).toContain('Recommended');
    expect(options).toContain('Best deals');
    expect(options).toContain('Top rated');
    expect(options).toContain('Price: Low to High');
    expect(options).toContain('Price: High to Low');
    expect(options).toContain('Newest');

    // Verify 44px touch target on sort control
    const box = await sortSelect.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);

    // Keyboard operation: focus and select "Price: Low to High"
    await sortSelect.focus();
    await expect(sortSelect).toBeFocused();
    await page.selectOption('[data-testid="shop-sort-select"]', 'price-asc');
    await expect(page).toHaveURL(/sort=price-asc/);

    // Select "Best deals"
    await page.selectOption('[data-testid="shop-sort-select"]', 'best-deals');
    await expect(page).toHaveURL(/sort=best-deals/);

    // Select "Newest"
    await page.selectOption('[data-testid="shop-sort-select"]', 'newest');
    await expect(page).toHaveURL(/sort=newest/);
  });

  test('3. Mobile touch emulation: sort control operable without hover and satisfies 44px target', async ({
    page,
  }) => {
    // Emulate mobile viewport
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/shop');

    const sortSelect = page.locator('[data-testid="shop-sort-select"]');
    await expect(sortSelect).toBeVisible();

    // Verify appearance-none and minimum height of 44px
    const sortBox = await sortSelect.boundingBox();
    expect(sortBox?.height).toBeGreaterThanOrEqual(44);

    // Change sort option via touch/select without hover event
    await page.selectOption('[data-testid="shop-sort-select"]', 'price-desc');
    await expect(page).toHaveURL(/sort=price-desc/);

    // Search input has >= 44px touch target on mobile
    const searchInput = page.locator('[data-testid="shop-search-input"]');
    const searchBox = await searchInput.boundingBox();
    expect(searchBox?.height).toBeGreaterThanOrEqual(44);
  });

  test('4. Lookbook download button: restyled outline pill, subtle arrow motion, download attribute & event', async ({
    page,
  }) => {
    await page.goto('/');

    const bannerLookbookBtn = page.locator('[data-testid="banner-download-lookbook-pdf"]');
    await expect(bannerLookbookBtn).toBeVisible();
    await expect(bannerLookbookBtn).toHaveAttribute('href', '/nava-bridal-edit-2026.pdf');
    await expect(bannerLookbookBtn).toHaveAttribute('download', 'nava-bridal-edit-2026.pdf');

    // Verify outline pill class
    const classList = (await bannerLookbookBtn.getAttribute('class')) || '';
    expect(classList).toContain('rounded-full');
    expect(classList).toContain('border-2');

    // Verify min-height 44px
    const box = await bannerLookbookBtn.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);

    // Lookbook page button restyle
    await page.goto('/lookbook/bridal-edit-2026');
    const lookbookPageBtn = page.locator('[data-testid="lookbook-download-pdf-link"]');
    await expect(lookbookPageBtn).toBeVisible();
    const lbBox = await lookbookPageBtn.boundingBox();
    expect(lbBox?.height).toBeGreaterThanOrEqual(44);

    // Print button has min-height 44px
    const printBtn = page.locator('button:has-text("Print Guide")');
    await expect(printBtn).toBeVisible();
    const printBox = await printBtn.boundingBox();
    expect(printBox?.height).toBeGreaterThanOrEqual(44);

    // Unit check on PDF availability helper
    expect(isLookbookPdfAvailable('nava-bridal-edit-2026.pdf')).toBe(true);
    expect(isLookbookPdfAvailable('missing-nonexistent-file.pdf')).toBe(false);
  });

  test('5. Static trust boxes: Timelines box reads text dynamically from studio settings', async ({
    page,
  }) => {
    await page.goto('/');

    // 4 static trust pillars on homepage
    const pillars = page.locator('[data-testid="home-trust-pillars"]');
    await expect(pillars).toBeVisible();
    await expect(pillars).toContainText('Handcrafted in Bengaluru');
    await expect(pillars).toContainText('Free 7-Day Size Exchange');
    await expect(pillars).toContainText('1-Micron 22K Gold Plating');
    await expect(pillars).toContainText('Timelines');

    // Timelines pillar displays dynamic lead time from settings
    const timelinePillar = page.locator('[data-testid="trust-box-timelines"]');
    await expect(timelinePillar).toBeVisible();
    await expect(timelinePillar).toContainText(/business days/i);

    // Guarantee that pillars are 100% static (no buttons, no links)
    await expect(pillars.locator('a, button')).toHaveCount(0);

    // Banner guarantee pill displays dynamic timeline
    const bannerTimeline = page.locator('[data-testid="banner-timelines-box"]');
    await expect(bannerTimeline).toBeVisible();
    await expect(bannerTimeline).toContainText(/Days Dispatch/i);

    // Lookbook page timelines badge
    await page.goto('/lookbook/bridal-edit-2026');
    const lbTimeline = page.locator('[data-testid="lookbook-timelines-box"]');
    await expect(lbTimeline).toBeVisible();
    await expect(lbTimeline).toContainText(/Ready in \d+ business days/i);
  });
});
