# NAVA Creations — Marketing & Technical Claims Audit

This audit records developer jargon, third-party vendor names, and unverified commercial/legal claims found across the storefront codebase, alongside verified replacement copy applied in Phases 3–8.

| Location | Original Copy / Jargon | Classification | Owner Action / Verified Replacement Copy |
| --- | --- | --- | --- |
| Checkout, Order Page, Trust Strip, Cart, Lookbook | `Sovereign Zero-MDR`, `Zero-MDR`, `Zero Payment Gateway Surcharge (Direct NPCI / BharatPe)` | Developer / fintech jargon + vendor reference | Replaced with `"Pay with UPI. No extra fees."`, `"Secure payment"`, and `"Bengaluru Atelier"` branding. |
| Checkout UPI description | `(mc=5944, mode=02)`, `Auto-confirms within seconds` | Internal protocol parameters + overpromise on static QR | Removed internal UPI params; pending payments clearly state `"Payment will be confirmed after bank statement verification"`. |
| Checkout footer box & APIs | `Direct UPI / Cash on Delivery. Server-authoritative integer paise.` | Developer jargon | Replaced with `"Clear pricing in INR. Taxes included."` |
| Order / Product / Footer / Lookbook | `100% Insured Delivery with Keepsake Box`, `Pan-India Insured Dispatch` | Unverified transit insurance claim | Removed unverified `"100% Insured"` phrasing until owner confirms policy; replaced with `"Protective keepsake box packaging"` and `"Carefully packed Pan-India dispatch"`. |
| Order notifications, Track & Checkout | `Fast2SMS Delivery Gateway`, `Meta Cloud API + wa.me`, `Resend / SMTP Delivery` | Internal infrastructure vendors | Removed all vendor names from customer pages and email HTML; replaced with `"Updates sent on WhatsApp"`. |
| Printable invoice & Email receipt | `TAX INVOICE`, `#printable-tax-invoice` | Unverified GST registration status | Renamed `"ORDER RECEIPT"` / `"Receipt #"` gated behind `gstStatus` (`none` by default). Consult a CA before enabling GST Tax Invoices. |
| Checkout Cards/NetBanking radio | `Cards / Net Banking / Direct Bank Wire — All Major Banks` | Unimplemented payment rail | Removed from checkout UI until a live payment gateway (e.g., Razorpay/Cashfree/PayU) with signed webhooks is integrated. |
| Catalog Product Ratings & Reviews | Hardcoded baseline scores & seeded synthetic review counts | Fabricated social proof | Removed synthetic review defaults from `ReviewService`; products with 0 reviews honestly display `0` reviews and omit `aggregateRating`/`review` from JSON-LD. |
| Cart Reward Bar | `Instant NAVA Wallet Cashback` / `BharatPe` | Misleading reward timing & vendor leak | Replaced with accurate deferred messaging (`CREDITED_AFTER_DELIVERY_AND_RETURN_WINDOW`) once orders pass the return window without cancellation/return. |
| Homepage Trust Pillars, Lookbook & Bridal Banner | `1-Micron 22K Gold Plating` | Material & plating thickness specification claim | Owner must confirm supplier electro-plating micron assay / batch specification (`>= 1 micron 22K`) prior to general launch, or replace copy with `"22K gold-toned finish"`. |
