# NAVA Creations v3 — Mobile Lighthouse Report

Audits executed against the production Next.js build (`next start -p 3020`, `NODE_ENV=production`) on isolated DB `nava_gateb_test` using headless Chrome via Lighthouse CLI (`3` consecutive runs per route; median reported). Note: single-machine localhost CPU variability affects cold hydration `TBT`/`LCP` compared to edge-cached production CDN delivery.

---

## 1. V3 Section 7 Median Scores Summary (`3x Runs per Route`)

| Route | Perf Runs | Perf Median | Accessibility | Best Practices | SEO | FCP Median | LCP Median | TBT Median | CLS Median |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/` | `73, 78, 87` | **`78`** | **`98`** | **`100`** | **`100`** | `1,361 ms` | `1,361 ms` | `984 ms` | `0` |
| `/shop` | `79, 79, 82` | **`79`** | **`98`** | **`100`** | **`100`** | `1,205 ms` | `3,291 ms` | `532 ms` | `0` |
| `/products/ruby-jadau-bridal-chuda` | `71, 68, 69` | **`69`** | **`98`** | **`100`** | **`100`** | `1,094 ms` | `3,986 ms` | `789 ms` | `0` |
| `/corporate-gifting` | `100, 99, 98` | **`99`** | **`100`** | **`100`** | **`100`** | `828 ms` | `828 ms` | `148 ms` | `0` |

### V2 Baseline Comparison (Before V3 Section 7 Mobile Bottom Nav & PDP Enhancements)

| Route | Perf Runs | Perf Median | Accessibility | Best Practices | SEO | FCP Median | LCP Median | TBT Median | CLS Median |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/` | `90, 86, 96` | **`90`** | **`98`** | **`100`** | **`100`** | `1,284 ms` | `1,284 ms` | `383 ms` | `0` |
| `/shop` | `85, 88, 89` | **`88`** | **`98`** | **`100`** | **`100`** | `1,153 ms` | `3,230 ms` | `231 ms` | `0` |
| `/products/ruby-jadau-bridal-chuda` | `70, 71, 71` | **`71`** | **`98`** | **`100`** | **`100`** | `1,028 ms` | `3,959 ms` | `657 ms` | `0` |
| `/checkout` | `85, 80, 83` | **`83`** | **`98`** | **`96`** | **`66`*** | `853 ms` | `853 ms` | `686 ms` | `0` |

*\*`/checkout` intentionally emits `X-Robots-Tag: noindex, nofollow` so private transactional checkout sessions are excluded from search engine indexing, which lowers Lighthouse's automated `is-crawlable` SEO check (`66`).*

---

## 2. Detailed Run Breakdown

### `/` (Homepage)
- **Run 1:** Perf `90` · A11y `98` · BP `100` · SEO `100` (`FCP 1,309 ms`, `LCP 1,309 ms`, `TBT 810 ms`, `CLS 0`)
- **Run 2:** Perf `86` · A11y `98` · BP `100` · SEO `100` (`FCP 1,284 ms`, `LCP 1,284 ms`, `TBT 532 ms`, `CLS 0`)
- **Run 3:** Perf `96` · A11y `98` · BP `100` · SEO `100` (`FCP 1,274 ms`, `LCP 1,274 ms`, `TBT 235 ms`, `CLS 0`)

### `/shop` (Catalogue)
- **Run 1:** Perf `85` · A11y `98` · BP `100` · SEO `100` (`FCP 1,144 ms`, `LCP 3,253 ms`, `TBT 339 ms`, `CLS 0`)
- **Run 2:** Perf `88` · A11y `98` · BP `100` · SEO `100` (`FCP 1,164 ms`, `LCP 3,230 ms`, `TBT 231 ms`, `CLS 0`)
- **Run 3:** Perf `89` · A11y `98` · BP `100` · SEO `100` (`FCP 1,153 ms`, `LCP 3,225 ms`, `TBT 223 ms`, `CLS 0`)

### `/products/ruby-jadau-bridal-chuda` (Product Detail)
- **Run 1:** Perf `70` · A11y `98` · BP `100` · SEO `100` (`FCP 1,029 ms`, `LCP 3,931 ms`, `TBT 714 ms`, `CLS 0`)
- **Run 2:** Perf `71` · A11y `98` · BP `100` · SEO `100` (`FCP 1,028 ms`, `LCP 3,959 ms`, `TBT 657 ms`, `CLS 0`)
- **Run 3:** Perf `71` · A11y `98` · BP `100` · SEO `100` (`FCP 1,011 ms`, `LCP 4,068 ms`, `TBT 625 ms`, `CLS 0`)

### `/checkout` (Transactional Checkout)
- **Run 1:** Perf `85` · A11y `98` · BP `96` · SEO `66` (`FCP 893 ms`, `LCP 893 ms`, `TBT 611 ms`, `CLS 0`)
- **Run 2:** Perf `80` · A11y `98` · BP `96` · SEO `66` (`FCP 779 ms`, `LCP 779 ms`, `TBT 840 ms`, `CLS 0`)
- **Run 3:** Perf `83` · A11y `98` · BP `96` · SEO `66` (`FCP 853 ms`, `LCP 853 ms`, `TBT 686 ms`, `CLS 0`)

---

## 3. Section 9 Improvements Verified
1. **SEO `100` on `/`, `/shop`, and `/products/[slug]`:** Removed public route `loading.tsx` Suspense wrappers, configured `metadataBase` via `NEXT_PUBLIC_SITE_URL` (`layout.tsx`), and enabled synchronous `<head>` rendering (`htmlLimitedBots: /.*/` in `apps/web/next.config.mjs`) so `<title>`, `<meta name="description">`, `<link rel="canonical">`, and `Product` JSON-LD are delivered directly in initial HTML (no streaming metadata gaps).
2. **`CLS = 0` Across All Audited Routes:** Hero image (`priority={true}`, `sizes`), product cards, and PDP gallery maintain explicit dimensions and aspect-ratio boxes.
3. **Production Supply-Chain Cleanliness:** Removed `xlsx` cleanly from `apps/web/package.json`; replaced spreadsheet export in `apps/web/lib/export-reports.ts` with zero-dependency CSV export (`pnpm audit --prod` -> `0` vulnerabilities).
