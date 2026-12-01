# NAVA Creations — Product Marketing Context

- **Document Version:** `1.0.0`
- **Last Updated:** `2026-12-01`
- **Grounded Sources:** Verified codebase (`apps/web`, `@nava/domain`), `nava_gateb_test` catalog snapshot (`14` published non-test SKUs across `7` active categories and `4` published collections), installed `.agents/skills/` & `.agent/skills/marketingskills` (`53` skills, commit `5b2b400`).

---

## 1. Product Overview

- **One-line description:** Handcrafted Indian bridal chudas, Kundan kadas, silk-thread stacks, and curated wedding return-gift bangles crafted from our Bengaluru studio with bespoke saree-colour matching and zero-MDR direct studio payments.
- **Product category:** Artisan Indian Bridal & Festive Bangle D2C Atelier (retail + high-touch custom wedding/corporate gifting).
- **Price Architecture (Observed Seeded Catalog):**
  - Entry Festive & Silk Thread / Return Gifts: **₹1,299 – ₹1,899** (`Mysore Silk Thread Festive Bangle Stack` at ₹1,299; `Festive Velvet Return Gift Bangle Box (Set of 6 Pairs)` at ₹1,299; `Handcrafted Meenakari Floral Bangle Set` at ₹1,499; `Classic Kemp Set` at ₹1,899; `Temple Nakshi Antique Gold Kada Pair` at ₹1,899).
  - Everyday Heirloom & Bridal Trousseau Accessories: **₹2,199 – ₹2,999** (`Heirloom Pearl & Kundan Bridal Matha Patti` at ₹2,199; `Antique Gold Kundan Bangles` & `Jaipuri Meenakari Gold-Plated Kada Pair` at ₹2,499; `Regal Meenakari Bridal Kada` at ₹2,999).
  - Flagship Bridal Chuda & Heirloom Kangans: **₹3,199 – ₹4,599** (`Hyderabad Lac & Mirror Work Chuda Set` at ₹3,199; `Regal Kundan Bridal Chuda & Kada Set` & `Bespoke Kundan Heirloom Bridal Chuda Set` at ₹3,499; `Ruby Jadau Bridal Chuda Set` at ₹3,999; `Temple Nakshi Lakshmi Bridal Kangan` at ₹4,599).
  - Shipping & Fulfilment Thresholds (`StudioSettings` defaults): Free standard shipping above **₹1,999** (`₹150` below threshold), standard dispatch lead time `4 days`, return window `7 days`.
  - Bulk & Wedding Gifting Tiers: Minimum `10` sets, tiered studio quote builder (`Quote` tokens + WhatsApp concierge workflow).

## 2. Target Audience & Personas

1. **South Indian & Pan-Indian Bride / Sister of the Bride (Primary D2C Buyer)**
   - **Occasion:** Muhurtham, Sangeet, Mehendi, Reception, Bridal Trousseau, Karwa Chauth / Varalakshmi Pooja.
   - **Jobs to be Done:** Match bangle colours precisely to silk saree / lehenga zari without visiting crowded bazaars, guarantee exact Indian bangle wrist fit (`2.2`, `2.4`, `2.6`, `2.8`, `2.10`), and avoid cracked stones or delayed courier arrival right before wedding dates.
2. **Wedding Host & Family Bulk Planner (High-AOV Quote Buyer)**
   - **Occasion:** Haldi favours, Mehendi giveaways, Tambulam / return-gift hampers (`10–250` boxes).
   - **Jobs to be Done:** Get reliable unit pricing tiers, uniform velvet-box presentation, saree/theme coordination, GST invoice option, and dependable studio timelines via a single WhatsApp consultation and formal quote link.
3. **Festival & Corporate Gift Coordinator (B2B / Gifting)**
   - **Occasion:** Diwali, Dussehra, Golu, corporate cultural gifting.
   - **Jobs to be Done:** Procure packaged Indian keepsake sets with optional packing-slip price hiding and invoice GSTIN support.

## 3. Core Problems, Pain Points & Competitive Landscape

- **Marketplaces (Amazon / Flipkart / Meesho):** Poor colour calibration against wedding silks, generic sizing descriptions, fragile packaging, high return-damage rates, zero saree-matching help.
- **Unorganized Local Jewelry Bazaars:** Zero price transparency, no structured pre-dispatch stock holds, manual WhatsApp guesswork without order tracking links or clear return policies.
- **High-End Fine Gold Showrooms:** Prohibitive budget for bridesmaids, destination weddings, multi-outfit colour switches, or bulk favours.

## 4. NAVA Differentiation & Value Proposition

- **Bespoke Saree-Swatch Matching (`/corporate-gifting` & Enquiry CRM):** Customers upload their saree photo (EXIF-stripped privately under `SareeUpload`), select exact Indian bangle sizes (`2.2`–`2.10`) using the interactive wrist-sizing guide, and receive formal shareable quotes (`/quote/[token]`).
- **Transparent Zero-MDR Checkout & Bank-Settled Verification:** Supports direct Merchant UPI Intent + Dynamic QR (`upi://pay`, `@` unencoded), verified Bank Transfer (NEFT/RTGS above configurable threshold), and rule-checked Cash on Delivery with pincode/category/customised item safeguards.
- **Honest Storefront Signals:** Genuine MRP comparison only when flagged verified (`isGenuineMrp`), real server-backed stock holds (`InventoryReservation`), verified-purchase-only review badges, and zero fabricated countdowns or fake viewer counts.

## 5. Customer Objections & Anti-Personas

- **Top Objections & Proof Answers:**
  1. *"What if my bangle size doesn't fit?"* -> Built-in Indian bangle wrist diameter chart (`2.2`–`2.10`) + size-exchange request workflow on order tracking (`/orders/[orderNumber]`).
  2. *"Will UPI payment get lost without Razorpay?"* -> Exact dynamic QR amount lock, order reference tag (`NAVA-...`), claim UTR submission + `2 to 4 business hours` manual bank-credit verification guarantee + email/WhatsApp order status updates.
  3. *"Can you match a multi-tone Kanjeevaram silk saree?"* -> Direct saree photo upload on custom enquiry leading to curated colour palettes & formal studio quote.
- **Anti-Personas:** Customers looking for unverified ₹199 plastic street bangles or overnight impulse marketplace returns without handcrafted lead times.

## 6. Brand Voice & Lexicon

- **Attributes:** Warm & knowledgeable atelier tone (not stiff corporate); Artisanal & regional craft accuracy (`Jadau`, `Kundan`, `Lac`, `Temple Nakshi`, `Meenakari`, `Kemp`, `Kangan`, `Chuda`); Quiet luxury without hype (no `"HURRY! ONLY 1 LEFT!"`, zero emojis in studio copy/UI, no AI filler contrast structures).
- **Words We Use:** *Handcrafted in India, Bengaluru Studio Atelier, Bridal Edit, Heirloom Keepsake, Saree-Matched Palette, Indian Bangle Sizing (2.2–2.10), Velvet Keep-Safe Box, Artisanal Finish*.
- **Words We Avoid:** *Cheap, imitation plastic, flash sale madness, guaranteed 1000x ROI, broker, dropship*.

---

## 7. Changelog

- **v1.0.0 (`2026-12-01`):** Initial grounded product-marketing context derived directly from NAVA Creations codebase, verified database catalog (`14` published SKUs), studio settings, and `product-marketing` skill framework.
