/**
 * Single shared label map for human-readable roles, order/payment/product statuses,
 * and audit entities across admin and storefront UI.
 */

export const ROLE_HUMAN_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'Super admin',
  ADMIN: 'Super admin',
  STORE_MANAGER: 'Store manager',
  ORDER_OPERATOR: 'Order operator',
  CATALOG_EDITOR: 'Catalogue editor',
  CUSTOMER: 'Customer',
  SYSTEM: 'System',
};

export function humanizeRole(role?: string | null): string {
  if (!role) return 'Super admin';
  const key = role.trim().toUpperCase();
  if (ROLE_HUMAN_LABELS[key]) return ROLE_HUMAN_LABELS[key];
  const spaced = role.replace(/_/g, ' ').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING_PAYMENT: 'Awaiting your payment',
  AWAITING_PAYMENT_VERIFICATION: 'Payment under review',
  PAYMENT_CONFIRMED: 'Payment confirmed',
  PROCESSING: 'Packing',
  SHIPPED: 'Shipped',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  RETURN_REQUESTED: 'Return requested',
  RETURNED: 'Returned',
  REFUND_PENDING: 'Refund in progress',
  REFUNDED: 'Refunded',
  EXPIRED: 'Expired',
};

export function humanizeOrderStatus(status?: string | null, paymentState?: string | null): string {
  if (paymentState === 'under_review') return 'Payment under review';
  if (paymentState === 'refund_pending') return 'Refund in progress';
  if (paymentState === 'refunded') return 'Refunded';
  if (!status) return 'Awaiting your payment';
  const key = status.trim().toUpperCase();
  if (ORDER_STATUS_LABELS[key]) return ORDER_STATUS_LABELS[key];
  const spaced = status.replace(/_/g, ' ').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  INITIATED: 'Awaiting your payment',
  AWAITING_VERIFICATION: 'Payment under review',
  VERIFIED: 'Payment verified',
  FAILED: 'Payment failed',
  EXPIRED: 'Payment expired',
  REFUND_PENDING: 'Refund in progress',
  REFUNDED: 'Refunded',
};

export function humanizePaymentStatus(status?: string | null): string {
  if (!status) return 'Awaiting your payment';
  const key = status.trim().toUpperCase();
  return PAYMENT_STATUS_LABELS[key] || humanizeOrderStatus(key);
}

export const PRODUCT_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Published',
  SCHEDULED: 'Scheduled',
  ARCHIVED: 'Archived',
};

export function humanizeProductStatus(status?: string | null, publishAt?: Date | string | null): string {
  if (!status) return 'Draft';
  const key = status.trim().toUpperCase();
  if (key === 'PUBLISHED' && publishAt && new Date(publishAt) > new Date()) {
    return 'Scheduled';
  }
  return PRODUCT_STATUS_LABELS[key] || 'Draft';
}

export const ENQUIRY_STATUS_LABELS: Record<string, string> = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  QUOTED: 'Quoted',
  ACCEPTED: 'Accepted',
  CONVERTED: 'Converted',
  LOST: 'Lost',
};

export function humanizeEnquiryStatus(status?: string | null): string {
  if (!status) return 'New';
  const key = status.trim().toUpperCase();
  return ENQUIRY_STATUS_LABELS[key] || 'New';
}

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  UPI_MERCHANT_QR: 'Direct UPI',
  COD: 'Cash on Delivery',
  BANK_TRANSFER: 'Bank Transfer',
};

export function humanizePaymentMethod(method?: string | null): string {
  if (!method) return 'Direct UPI';
  return PAYMENT_METHOD_LABELS[method] || method.replace(/_/g, ' ');
}

export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  ORDER_PAYMENT: 'Payments',
  Payment: 'Payments',
  Order: 'Orders',
  ORDER: 'Orders',
  Refund: 'Refunds',
  ReturnRequest: 'Returns',
  Quote: 'Quotes',
  PRODUCT: 'Products',
  CATEGORY: 'Categories',
  COLLECTION: 'Collections',
  STUDIO_SETTINGS: 'Settings',
  PRODUCT_REVIEW: 'Reviews',
  ORDER_NOTIFICATION: 'Notifications',
  NOTIFICATION_PREFERENCE: 'Alert Preferences',
  OWNER_ALERT: 'Security & Owner Alerts',
  FUNNEL_EVENT: 'Storefront Activity',
  Product: 'Catalogue',
  User: 'Staff & Accounts',
  STAFF_USER: 'Staff & Roles',
  USER_SECURITY: 'Security & 2FA',
  StoreContent: 'Storefront Content',
  STOREFRONT_CONTENT: 'Storefront Content',
  Enquiry: 'Enquiries',
  Coupon: 'Promotions',
  Customer: 'Customers',
};

export function humanizeAuditEntity(entity?: string | null): string {
  if (!entity) return 'Studio';
  return AUDIT_ENTITY_LABELS[entity] || entity.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function humanizeRecentActivitySentence(act: {
  action: string;
  entity: string;
  entityId: string;
  actorName: string;
  actorRole: string;
}): string {
  const actor = act.actorName && act.actorName !== 'System' ? act.actorName : 'System';
  const roleLabel = humanizeRole(act.actorRole);
  const actionMap: Record<string, string> = {
    PAYMENT_VERIFIED: `Verified payment for ${act.entityId}`,
    PAYMENT_REJECTED: `Rejected payment claim for ${act.entityId}`,
    ORDER_MANUAL_MARK_PAID: `Manually confirmed payment for ${act.entityId}`,
    ORDER_SHIPPED: `Marked order ${act.entityId} as shipped`,
    ORDER_DELIVERED: `Marked order ${act.entityId} as delivered`,
    STORE_STATUS_CHANGED: 'Updated store open/paused status',
    SETTINGS_UPDATED: 'Updated studio settings',
    SETTINGS_VPA_CHANGED: 'Updated merchant UPI payment details',
    CONTENT_UPDATED: 'Updated storefront text content',
    OWNER_ALERT_NEW_DEVICE_LOGIN: 'New device sign-in detected for studio account',
    STAFF_CREATED: 'Created a studio staff account',
    STAFF_UPDATED: 'Updated studio staff role or status',
    CRON_DAILY_SUMMARY: 'Ran daily morning summary job',
    CRON_RESERVATION_SWEEP: 'Ran reservation expiry sweep',
  };
  const base =
    actionMap[act.action] ||
    `${act.action.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())} (${humanizeAuditEntity(act.entity)})`;
  return `${base} · ${actor} (${roleLabel})`;
}
