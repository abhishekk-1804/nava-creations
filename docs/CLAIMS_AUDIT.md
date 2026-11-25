# NAVA Creations — Marketing & Technical Claims Audit

This audit records developer jargon, third-party vendor names, and unverified commercial/legal claims found in the storefront codebase, alongside the verified replacement copy applied in Phases 3–6.

| Location | Original Copy / Jargon | Classification | Owner Action / Replacement Copy |
| --- | --- | --- | --- |
| Checkout, Order Page, Trust Strip | `Sovereign Zero-MDR`, `Zero-MDR`, `Zero Payment Gateway Surcharge (Direct NPCI / BharatPe)` | Developer / fintech jargon + vendor reference | Replace with `"Pay with UPI. No extra fees."` and `"Secure payment"`. |
| Checkout UPI description | `(mc=5944, mode=02)`, `Auto-confirms within seconds` | Internal protocol parameters + overpromise on static QR | Remove codes; static QR stays honest (`"Pay with your UPI app, then share your payment confirmation"` / `"We'll confirm after checking our bank statement"`). |
| Checkout footer box & APIs | `Direct UPI / Cash on Delivery. Server-authoritative integer paise.` | Developer jargon | Replace with `"Clear pricing in INR. Taxes included."` |
| Order / Product / Footer | `100% Insured Delivery with Keepsake Box`, `Pan-India Insured Dispatch` | Unverified insurance policy claim | Needs owner confirmation of transit insurance policy. Replaced in customer UI with `"Protective keepsake box packaging"`. |
| Order notifications & Checkout | `Fast2SMS Delivery Gateway`, `Meta Cloud API + wa.me`, `Resend / SMTP Delivery` | Internal infrastructure vendors | Hide vendors from customers; use `"Updates sent on WhatsApp"`. |
| Printable invoice | `TAX INVOICE`, `#printable-tax-invoice` | Unverified GST registration status | Renamed `"Order Receipt"` / `"Receipt #"` gated behind `gst_status` (`none` by default). Owner must confirm GST registration & HSN formatting with a CA before enabling GST Tax Invoices. |
| Checkout Cards/NetBanking radio | `Cards / Net Banking / Direct Bank Wire — All Major Banks` | Unimplemented payment rail (opens UPI/IMPS modal) | Audit in Phase 3: hide unimplemented card payment option until a live payment gateway (e.g. Razorpay/Cashfree/PayU) is integrated; log in `OPEN_QUESTIONS.md`. |
