# NAVA Creations V5 — Grounded Marketing & Promotions Strategy (`NAVA_MARKETING_STRATEGY.md`)

**Prepared By:** Studio Engineering & Growth Architecture  
**Date:** 2026-12-01  
**Baseline Anchor:** Pre-launch test environment (`nava_gateb_test`, `feat/nava-v2`); live customer order telemetry starts once production opens (see open gaps below).

---

## 1. Installed Marketing Skills Audit & OfferKit Architecture Study

### 1.1 Installed Skill Inventory (Verified Locally)
- `.agents/skills/` and `.agent/skills/marketingskills/` contain **53 installed marketing skills** sourced from `coreyhaines31/marketingskills` (verified commit `5b2b400`, *Merge pull request #1019 from coreyhaines31/integrate/vendor-guides-batch*).
- Directly applied skills for this strategy & Stage 7 execution:
  - `product-marketing` (`v2.2.3`) -> Grounded canonical positioning stored in [`.agents/product-marketing.md`](../.agents/product-marketing.md).
  - `marketing-plan` (`v1.2.6`) -> AARRR structure, honest current-state separation of observed vs target metrics.
  - `pricing` & `offers` -> Free shipping threshold optimization (₹1,999 anchor), AOV bundles, margin-floor discipline.
  - `cro`, `signup`, `onboarding`, `emails`, `referrals`, `seo-audit`, `ai-seo`, `schema` -> Funnel conversion, post-purchase referral loop, structured JSON-LD & UTM attribution.

### 1.2 Study of `offerkit/offerkit` Architectural Principles
Reviewing `offerkit/offerkit` (`offerkit.dev` / GitHub) surfaces five architectural invariants directly adopted in Stage 7 of NAVA Creations V5:
1. **Strict Validation vs. Redemption Separation:** Interactive storefront preview / Coupon Simulator (`/api/promotions/validate` & `/admin/promotions`) MUST run side-effect-free rule evaluation with transparent human-readable eligibility diagnostics without incrementing `usedCount` or creating a `CouponRedemption` row.
2. **Idempotent Transactional Commit:** Actual discount redemption locks inside the checkout database transaction using unique idempotency keys (`orderId` / `paymentReference`) and an append-only `CouponRedemption` ledger (`APPLIED` -> `RELEASED` on order cancellation / refund) so retries, double clicks, or webhook replays never double-consume usage limits or corrupt financial attribution.
3. **Integer Minor-Unit (Paise) Determinism:** All percentage discounts, tiered spend caps, BOGO / Bundle pricing, free-gift thresholds, and shipping waivers calculate strictly in **integer paise** (`Math.round` / deterministic floor) matching `@nava/domain`.
4. **Campaign Containers & Stacking Governance:** Coupons belong to optional `Campaign` containers (`goal`, `budget`, `channel`, `startsAt`/`endsAt` IST, default CTA tracking), enforcing explicit `stackable` vs `exclusive` rules (`STACKABLE`, `EXCLUSIVE`, `PRIORITY_BEST_PRICE`).
5. **Reversible Financial Snapshot:** Every order preserves an immutable snapshot of applied promotion rules, discount allocation, and expected unit margin so cancellations, returns, and retroactive coupon edits never rewrite historical accounting.

---

## 2. Live Catalog Economics & Threshold Anchors

| Tier | Representative Seeded SKUs | Price Range | Role in Merchandising Funnel |
|---|---|---|---|
| **Entry & Favours** | Mysore Silk Thread Stack, Return Gift Box (6 Pairs), Meenakari Floral | ₹1,299 – ₹1,499 | Cart-builder & Wedding/Festival Return Gift hook |
| **Core Bestsellers** | Kemp Set, Temple Nakshi Kada Pair, Pearl Matha Patti, Antique Kundan | ₹1,899 – ₹2,499 | Primary paid-acquisition hero SKUs; natural cross-sell past ₹1,999 free shipping |
| **Bridal Flagships** | Hyderabad Lac Chuda, Regal Kundan Chuda, Ruby Jadau Chuda, Temple Lakshmi Kangan | ₹2,999 – ₹4,599 | High-ticket wedding anchor + bespoke consultation + referral catalyst |

**Current Baseline Gaps Flagged Honestly:**
- **COGS Coverage Gap (`14/14` published SKUs without recorded cost price in baseline DB):** Real unit cost (`costPricePaise`) must be entered via Stage 4 Cost Prices Quick-Entry before activating aggressive percentage discounts above 15%. Stage 7 Promotion Engine explicitly treats missing-COGS items conservatively (`WARNING` / `SUPER_ADMIN` override required before deep discounting).
- **Pre-Launch Funnel Baseline:** Only synthetic test orders/enquiries exist in `nava_gateb_test`; acquisition spend, real CAC, ROAS, and cohort LTV remain unmeasured until launch cohorts close.

---

## 3. AARRR Growth & Merchandising Architecture

### Stage A — Acquisition (Organic Search, AI Visibility, Bridal Lookbook & Social)
- **Programmatic & Editorial SEO + AI Visibility:** Preserve clean SSR metadata (`htmlLimitedBots: /.*/`), valid JSON-LD `Product` & `CollectionPage` schema (`schema` & `ai-seo` skills), and curated collection pages (`/collections/bridal-edit-2026`, `/collections/kundan-artistry`).
- **Lead Magnet — Bridal Edit 2026 Lookbook (`/nava-bridal-edit-2026.pdf`):** Zero-friction downloadable seasonal guide managed in Stage 2 Lookbook Studio to capture high-intent brides and bridesmaids.
- **Channel Attribution Discipline:** Require `utm_source` / `utm_medium` / `utm_campaign` capture across Instagram bio links, WhatsApp broadcasts, and Meta creatives — tracked in first-touch and last-touch attribution reports separate from manual bank-reconciled revenue.

### Stage B — Activation (Wrist Sizing & Bespoke Confidence)
- **Friction Removal on PDP:** Highlight size guidance (`2.2`–`2.10` Indian sizes), clear courier/dispatch timelines (`4 days` dynamically sourced from Studio Settings), transparent shipping rules (₹150 below ₹1,999; Free above ₹1,999), and clear COD / UPI availability before checkout.
- **Cart Threshold Nudge (₹1,999 Anchor):** Since core SKUs cluster at ₹1,299–₹1,899 (`Silk Thread ₹1,299`, `Meenakari ₹1,499`, `Kemp ₹1,899`), adding a **₹1,999 Free Shipping bar** + ₹500–₹700 hair accessory / add-on pairing raises AOV naturally without eroding margin via blanket sitewide coupons.

### Stage C — Retention (Concierge WhatsApp + Lifecycle Triggers)
- **Audited `wa.me` Studio Touchpoints (Stage 4):** Use owner-editable confirmation, payment-reminder, dispatch-AWB, and enquiry follow-up templates strictly with non-sensitive placeholders.
- **Festive Seasonal Drops (IST-Scheduled):** Use `Campaign` + IST-locked `validFrom`/`validUntil` (`Asia/Kolkata`) windows for Karwa Chauth, Varalakshmi, Diwali, and Peak Wedding Season (`Nov–Feb`, `Apr–Jun`).

### Stage D — Referral (Bridal Party & Family Word-of-Mouth Loop)
- **Built-in Wallet & Referral Ledger:** Advocate + Friend ₹200 reward ledger (`/account` & `/checkout`) already integrated with full reversal rules if a referred order cancels/refunds before verification.
- **Targeted Post-Delivery Prompt:** Trigger referral share CTA on `/orders/[orderNumber]` only after `DELIVERED` & verified payment settlement.

### Stage E — Revenue & Margin-Safe Promotional Playbook (Stage 7 Roadmap)
Every campaign type in the upgraded Promotion Engine follows strict OfferKit invariants and margin guardrails:

| Campaign Archetype | Mechanic | Target Segment | Margin Protection Rule |
|---|---|---|---|
| **Welcome First-Order** | ₹200 flat off or 10% capped at ₹350 above ₹1,999 | First-time customer (`MAX_USES_PER_CUSTOMER = 1`, `FIRST_ORDER_ONLY`) | Requires min order >= ₹1,999; preserves ₹1,799+ net realization |
| **Bridal Trousseau Ladder** | Spend ₹5,000 save ₹500 / Spend ₹8,000 save ₹1,000 (`TIERED_SPEND`) | Brides buying 2+ chudas/kadas (`AOV` booster) | Strictly integer paise tier lookup; capped discount < 13% |
| **Category Collection Spotlight** | 12% off `Hair Accessories` when paired with `Bridal` (`COMBO_BUNDLE` / `CATEGORY_DISCOUNT`) | Accessory cross-sell | Eligible categories scoped server-side |
| **Zero-MDR UPI Prepaid Perk** | Free express shipping or ₹100 off on `UPI_MERCHANT_QR` / `NET_BANKING_DIRECT` (`PAYMENT_METHOD_INCENTIVE`) | COD-eligible pincodes shifting to prepaid | Offsets COD courier fee + lowers RTO drag |
| **VIP Concierge Voucher** | Single-use personalized coupon linked to custom Quote / VIP segment (`PER_CUSTOMER_LIMIT = 1`) | Repeat bridal buyers & bulk hosts | Tracked in `CouponRedemption` ledger; cancelled orders auto-release usage |

**Non-Negotiable Promotional Safeguards:**
- Net realized margin below studio floor (`15%` critical warning / `< 0%` negative margin hard block) triggers explicit UI warning and blocks non-`SUPER_ADMIN` activation unless `SUPER_ADMIN` supplies a documented override reason (`PROMOTION_MARGIN_OVERRIDE` audit log).
- Zero fake countdown timers or artificial perpetual "EXPIRE IN 10 MIN" scams — every campaign schedule renders real IST timestamps (`validFrom`–`validUntil`).
