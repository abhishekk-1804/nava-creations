# NAVA Creations — Studio Admin Role Matrix

Every administrative endpoint enforces server-side role verification against `AdminSession` -> `User.role`.

| Capability | Studio Owner (`SUPER_ADMIN`) | Store Manager (`STORE_MANAGER`) | Order Operator (`ORDER_OPERATOR`) | Catalogue Editor (`CATALOG_EDITOR`) |
| --- | --- | --- | --- | --- |
| High-risk money & alert settings (UPI VPA, bank details, COD enable, owner alerts) | Yes (requires 5-min re-auth + typed confirm) | No (`403`) | No (`403`) | No (`403`) |
| Staff & role management (`/admin/staff`, create/disable/reset password) | Yes | No (`403`) | No (`403`) | No (`403`) |
| Danger Zone (customer DPDP erasure, permanent product delete) | Yes (with re-auth + typed confirm + reason) | Product delete only (when unreferenced) | No (`403`) | No (`403`) |
| Payment approval / rejection & refunds | Yes (2FA required if enforced) | Yes (2FA required if enforced) | Read-only (`403` on approve/reject) | No |
| Orders fulfilment (pack, ship, AWB, delivered) | Yes | Yes | Yes | No |
| Catalogue, inventory, reviews & content | Yes | Yes | No (`403` on content/inventory/reviews) | Yes (catalogue/inventory/reviews) |
| Personal security (`/admin/security`: 2FA, password, active sessions) | Yes | Yes | Yes | Yes |
