# NAVA CREATIONS V5 — Final Acceptance Matrix (`V5_FINAL_ACCEPTANCE.md`)

Every requirement below requires code verification, automated test coverage (Playwright Chromium + domain/unit where applicable), UI/responsive screenshots where UI-facing, and a verified Git commit SHA.

| Stage | Part(s) | Requirement Summary | Verification Evidence | Commit |
|---|---|---|---|---|
| **0** | Part 1–2 | Codebase audit, `V5_MASTER_EXECUTION_PLAN.md`, baseline static/RLS/build/E2E/Lighthouse/200-req benchmarks | `tsc`, `lint`, `pnpm test`, `verify-gateb-roles-and-rls.js`, `audit`, 419/420 baseline + `hello` cleanup -> 5/5 `step8-gaps`, Lighthouse & 200-req metrics | `33d7598` |
| **1** | Part 2 | Core stability, caching, `/products/preview` guard + rate limiting, `/categories/%E0%A4%A` 404, session-status isolated gate & benchmarks | `catalog-guard-cache.ts`, `middleware.ts`, `products/preview/[slug]/page.tsx`; `tsc`, `lint`, build, bypass check, 8/8 `v5-item10` + `step7` + `item8` pass | `a7250f1` |
| **2** | Part 3 | `.local-media/` dev/test adapter, `/api/media/*`, R2 error mapping, `SUPER_ADMIN` Test Storage Connection, Lookbook PDF upload/versioning/restore, 4MB+ JPEG & PDF Playwright tests | `LookbookVersion` migration `2026120101_v5_lookbook_versions` (2x scratch-tested, 37/37 RLS); `image-storage.ts`, `api/media/[...key]/route.ts`, `client-upload.ts`, `api/admin/content/lookbook/route.ts`, `api/lookbook/download/route.ts`; 18/18 Stage 2 Playwright tests pass | *(Stage 2 commit)* |
| **3** | Part 4 | Shared `%`-helper (`-0%` fixed), IST coupon dates, `Product.isTest` & test-order server flags, bank readiness, placeholder contact validation, reorder session audit, Go-Live checks | Pending Stage 3 verification | — |
| **4** | Part 5 | WhatsAppierge + templates, clickable COGS link + Cost Prices quick-entry, ProductForm sticky actions + copy/preview links, transactional Inventory + 409, ARIA Global Search | Pending Stage 4 verification | — |
| **5** | Part 6 | Versioned PaymentConfig, Payment Methods Manager, UPI lifecycle (`Draft`->`Retired`) + 2FA/reauth/QR match, order payment snapshots, Reissue instructions, Bank & COD enforcement | Pending Stage 5 verification | — |
| **6** | Part 7 | Marketing skills inspection, OfferKit reference notes, `.agents/product-marketing.md` & `docs/NAVA_MARKETING_STRATEGY.md` | Pending Stage 6 verification | — |
| **7** | Part 8–9 | Campaign Management Hub, Extended Content Studio, Flexible Promotion Engine (18 types, paise math, snapshots, margin guardrails, simulator) | Pending Stage 7 verification | — |
| **8** | Part 10–11 | Customer segments, Enquiries polish, Referrals ledger, BI Analytics & UTM first/last-touch attribution | Pending Stage 8 verification | — |
| **9** | Part 12–13, 15 | Storefront end-to-end integration review & responsive screenshots (`1440`/`1280`/`390` under `docs/screenshots/v5-final/`) | Pending Stage 9 verification | — |
| **10** | Part 14, 16–21 | Full 28+ new E2E tests, 3x consecutive suite passes (`seeded` + 2x `--no-seed`), security/RLS audit, `APPLY_TO_REAL_DB.md` restored-copy test, staging rehearsal docs, `v5.0.0-rc1` tag | Pending Stage 10 verification | — |
