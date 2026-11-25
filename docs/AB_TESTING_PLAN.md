# NAVA CREATIONS — Storefront Conversion & A/B Experimentation Plan (`v2`)

Because NAVA Creations focuses on high-consideration bridal & festive jewellery orders (often ₹1,500–₹8,000+ per bridal trousseau order), experiments must prioritize revenue per visitor (RPV), verified payment completion, and low return/sizing friction over shallow click-through metrics.

---

## Experiment Backlog (Prioritized by Expected Impact)

### 1. Product Page Wrist-Size Guidance Placement (High Priority)
- **Hypothesis:** Showing the interactive Bengaluru wrist-sizing trigger directly adjacent to the Bangle Size selector (vs. footer/banner only) will increase verified `add_to_cart` rate by reducing "not sure of my size" hesitation.
- **Primary Metric:** `add_to_cart` / `view_item` conversion rate on bridal chuda & kundan kadas.
- **Guardrail Metric:** Post-delivery size-exchange return rate (must stay `<= 5%`).
- **Minimum Sample Size:** ~1,200 PDP views per arm (~14 days minimum to cover weekday + weekend shopping cycles).

### 2. Pending Payment Page: Collapsed vs. Open Manual UTR Drawer After 2-Minute Hold
- **Hypothesis:** Keeping the manual 12-digit UTR input collapsed on load while auto-revealing a subtle nudge after 120 seconds reduces premature duplicate claims without hurting completion for customers whose UPI app did not return automatically.
- **Primary Metric:** Verified UPI payment rate within 15 minutes (`paymentState === 'paid'`).
- **Guardrail Metric:** Duplicate or malformed UTR support enquiries on WhatsApp.

### 3. Free Shipping & Post-Delivery Wallet Credit Framing (`/cart` & `/checkout`)
- **Hypothesis:** Framing ₹1,999+ orders with exact post-delivery wallet cashback eligibility + free insured courier increases Average Order Value (AOV) compared to shipping savings alone.
- **Primary Metric:** Verified checkout completion value (`purchase` RPV).
- **Guardrail Metric:** COD cancellation / RTO rate (ensure higher cart totals don't shift paid UPI buyers to COD).

### 4. PDP Delivery Estimator Placement Above vs. Below Fold
- **Hypothesis:** Allowing brides in South India / Bengaluru to check exact courier ETA by 6-digit pincode above the fold improves `begin_checkout` rate for wedding-date buyers.
- **Primary Metric:** `begin_checkout` rate per PDP session with 1+ pincode lookup.

---

## Statistical Discipline Rules
- Never stop a test early based on single-day peaks or incomplete payment-review cycles; wait until both arms cross a minimum 7–14 day window and 95% confidence (`p < 0.05`) on verified `purchase` completion.
- Track paid vs. refunded orders rather than raw `PAYMENT_PENDING` checkouts so A/B winners reflect real collected revenue.
