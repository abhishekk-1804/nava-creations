# NAVA CREATIONS — Admin Analytics & Metrics Audit

Every number shown on `/admin` (`ExecutiveAnalytics`) is documented below with its exact database source, calculation formula, and fallback behaviour when data is absent.

| Metric / Widget | Exact Source | Formula / Rule | Empty / Missing State |
| :--- | :--- | :--- | :--- |
| **Gross Revenue** | `Order.totalPaise` | Sum of `totalPaise / 100` for non-cancelled orders (excluding `isTestOrder = true` and `NAV-DEMO-UPI-001` unless `includeTestOrders=1`) | `₹0` (`0 orders`) |
| **Order Count & AOV** | `Order.id`, `Order.totalPaise` | `count(orders)` and `round(grossRevenueRupees / totalOrders)` | `0 orders`, `AOV: ₹0` |
| **Gross Margin & Artisanal Profit** | `OrderItem` + `ProductVariant.costPricePaise` / `Product.costPricePaise` | `(Revenue - Sum(COGS))` where `COGS = costPricePaise * quantity`. Only calculated when every sold item has a non-null `costPricePaise`. | `"Cost missing"` (`costMissingCount` shown) |
| **Estimated Net Margin / EBITDA** | Real COGS + `StudioSettings` assumptions | `Gross Profit - (Orders * (assumptionPackagingPaise + assumptionShippingPaise)) - (Revenue * assumptionReturnReservePct%)`. Labelled **Estimate based on assumptions**. | `"Not enough data"` or `"Cost missing"` |
| **Marketing ROAS & CAC** | `StudioSettings.adSpendPaise` + `Order.totalPaise` | `grossRevenuePaise / adSpendPaise` and `adSpendPaise / totalOrders` when `adSpendPaise > 0`. | `"Ad spend not configured"` |
| **Payment Mode Split** | `Order.paymentMethod` | Count and % share of `UPI_MERCHANT_QR` / `NET_BANKING_DIRECT` vs `COD`. | `"No sales yet"` |
| **Wrist Size Distribution** | `OrderItem.variantId -> ProductVariant.size` | Sum of `OrderItem.quantity` grouped by size (`2.2`, `2.4`, `2.6`, `2.8`, etc.). | `"No sales yet"` |
| **Collection / Category Share** | `OrderItem -> Product -> Category.name` | Sum of `OrderItem.lineTotalPaise` grouped by category. | `"No sales yet"` |
| **30-Day Revenue & Order Volume Trends** | `Order.createdAt`, `Order.totalPaise`, `Order.paymentMethod` | Exact daily buckets in IST for the last 30 days. Zero synthetic padding. | `₹0` on days with no orders |
| **Conversion Funnel** | `AuditLog` (`action = 'FUNNEL_EVENT'`) + `Order` (`order_paid`) | Raw counts per step (`view_product`, `select_size`, `add_to_bag`, `start_checkout`, `upi_intent_open`, `order_paid`). Step 5 labelled **5. UPI payment started**. Consistency check verifies `step[i] <= step[i-1]`. | `"Not enough data"` when views = 0 or funnel counts are inconsistent |
| **Size-Level Stockout Velocity Radar** | `ProductVariant.stockQuantity` + `OrderItem` (last 30 days) | `dailySalesRate = sold30d / 30`; `daysOfCover = stockQuantity / dailySalesRate` when `sold30d > 0`. | `"No sales yet"` when `sold30d === 0` |
| **What-If Margin Simulator** | Client-side scenario modeler seeded from real baseline | Clearly marked as **Scenario Simulation** using interactive discount, ROAS, and UPI share sliders. | Uses ₹0 baseline if no orders exist |
