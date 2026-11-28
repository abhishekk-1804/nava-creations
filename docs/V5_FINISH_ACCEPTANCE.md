# NAVA CREATIONS — V5 Finish & Verify Acceptance Matrix (`V5_FINISH_ACCEPTANCE.md`)

Every row requires **(a)** a browser-level Playwright test, **(b)** screenshots at `1440`, `1280`, and `390` px under `docs/screenshots/v5-finish/`, and **(c)** the verified commit SHA.

| Step | Requirement | Playwright Test(s) | Screenshot Evidence (`1440` / `1280` / `390`) | Commit |
| :--- | :--- | :--- | :--- | :--- |
| **Step 0** | Baseline reality check across all admin & key storefront routes before changes | Reality check crawl + HTTP status probe | `docs/screenshots/v5-finish/reality-check/adm_*.png`, `sf_*.png` | `b584a29` |
| **Step 1** | Banned copy guard crawl across all admin & storefront routes + top-bar role label `"Role: Super admin"` + humanized statuses + zero hardcoded analytics marketing claims | `apps/web/e2e/v5-finish-copy-guard.spec.ts` (`1. Static check...`, `2. Browser crawl...`), `apps/web/e2e/promotions-and-settings.spec.ts`, `apps/web/e2e/v3-lookbook-trust-contact.spec.ts` | `docs/screenshots/v5-finish/step1/admin_dashboard_{1440,1280,390}.png`, `admin_settings_{1440,1280,390}.png`, `storefront_track_390.png` | *(pending Step 1 commit)* |
