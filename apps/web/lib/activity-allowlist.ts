import { humanizeAuditEntity, humanizeEnquiryStatus, humanizeRole } from './human-labels';

/**
 * Strict positive allowlist of meaningful human/operational audit actions
 * surfaced on Owner Dashboard Recent Activity and /admin/audit ("Admin Activity" mode).
 * Telemetry, cron heartbeats, notification dispatches, and raw owner-alert records are excluded by omission.
 */
export const ADMIN_ACTIVITY_ALLOWLIST: readonly string[] = [
  // Payments & orders
  'PAYMENT_VERIFIED',
  'PAYMENT_VERIFIED_BACKORDER',
  'PAYMENT_VERIFIED_REFUND_INITIATED',
  'PAYMENT_REJECTED',
  'PAYMENT_VERIFICATION_REJECTED',
  'LATE_PAYMENT_UNDER_REVIEW',
  'LATE_WEBHOOK_TO_PAID_LATE',
  'WEBHOOK_AMOUNT_MISMATCH',
  'ORDER_MANUAL_MARK_PAID',
  'ORDER_SHIPPED',
  'ORDER_DELIVERED',
  'ORDER_BULK_MARK_PACKED',
  'ORDER_CANCELLED',
  'ORDER_TIMEOUT_CANCELLED',
  'COD_REMITTANCE_UPDATED',
  'ORDERS_CSV_EXPORT',
  'ORDER_MARKED_TEST',
  'ORDER_UNMARKED_TEST',

  // Refunds & returns
  'REFUND_REQUESTED',
  'REFUND_PROCESSED',
  'RETURN_REQUESTED',
  'RETURN_APPROVED',
  'RETURN_REJECTED',
  'RETURN_RECEIVED',
  'RETURN_COMPLETED',

  // Catalogue, collections, categories, promotions, enquiries & quotes
  'PRODUCT_CREATED',
  'PRODUCT_UPDATED',
  'PRODUCT_ARCHIVED',
  'PRODUCT_DUPLICATED',
  'PRODUCT_PERMANENT_DELETE',
  'BULK_PRICE_ADJUST',
  'CATEGORY_CREATED',
  'CATEGORY_UPDATED',
  'CATEGORY_MERGED',
  'COLLECTION_CREATED',
  'COLLECTION_UPDATED',
  'COUPON_CREATED',
  'COUPON_UPDATED',
  'QUOTE_CREATED',
  'ENQUIRY_UPDATED',

  // Reviews (moderation & verified submissions)
  'REVIEW_APPROVED',
  'REVIEW_REJECTED',
  'REVIEW_HIDDEN',
  'SUBMIT_REVIEW',

  // Settings, storefront content, staff, security & data governance
  'SETTINGS_UPDATED',
  'SETTINGS_VPA_CHANGED',
  'STORE_STATUS_CHANGED',
  'CONTENT_UPDATED',
  'CONTENT_RESTORED',
  'STAFF_CREATED',
  'STAFF_UPDATED',
  'STAFF_DISABLED',
  'STAFF_ROLE_CHANGED',
  'STAFF_PASSWORD_RESET',
  'ADMIN_2FA_ENABLED',
  'ADMIN_2FA_DISABLED',
  'ADMIN_PASSWORD_CHANGED',
  'ADMIN_SESSIONS_REVOKED_ALL',
  'CUSTOMER_DATA_ANONYMIZED',
  'TEST_DATA_CLEANUP',
] as const;

export function describeAdminActivity(input: {
  action: string;
  entity: string;
  entityId: string;
  newValues?: Record<string, unknown> | null;
}): string {
  const nv = input.newValues ?? {};
  switch (input.action) {
    case 'PAYMENT_VERIFIED':
      return `Verified payment for ${input.entityId}${nv.verifiedTransactionId ? ` (Ref: ${String(nv.verifiedTransactionId)})` : ''}`;
    case 'PAYMENT_VERIFIED_BACKORDER':
      return `Verified backorder payment for ${input.entityId}`;
    case 'PAYMENT_VERIFIED_REFUND_INITIATED':
      return `Verified payment and initiated refund for ${input.entityId}`;
    case 'PAYMENT_REJECTED':
    case 'PAYMENT_VERIFICATION_REJECTED':
      return `Rejected payment claim for ${input.entityId}${nv.reason ? `: ${String(nv.reason)}` : ''}`;
    case 'LATE_PAYMENT_UNDER_REVIEW':
      return `Flagged late payment claim on ${input.entityId} for review`;
    case 'LATE_WEBHOOK_TO_PAID_LATE':
      return `Recorded delayed bank payment for ${input.entityId}`;
    case 'WEBHOOK_AMOUNT_MISMATCH':
      return `Flagged payment amount mismatch on ${input.entityId}`;
    case 'ORDER_MANUAL_MARK_PAID':
      return `Manually marked order ${input.entityId} as paid${nv.bankReference ? ` (Ref: ${String(nv.bankReference)})` : ''}`;
    case 'ORDER_SHIPPED':
      return `Marked order ${input.entityId} as shipped${nv.trackingNumber ? ` (Tracking: ${String(nv.trackingNumber)})` : ''}`;
    case 'ORDER_DELIVERED':
      return `Marked order ${input.entityId} as delivered`;
    case 'ORDER_BULK_MARK_PACKED':
      return `Marked orders packed in bulk`;
    case 'ORDER_CANCELLED':
      return `Cancelled order ${input.entityId}`;
    case 'ORDER_TIMEOUT_CANCELLED':
      return `Cancelled unpaid expired order ${input.entityId}`;
    case 'COD_REMITTANCE_UPDATED':
      return `Updated cash-on-delivery remittance on ${input.entityId}`;
    case 'ORDERS_CSV_EXPORT':
      return `Exported ${nv.exportedCount !== undefined ? String(nv.exportedCount) + ' ' : ''}orders to CSV`;
    case 'ORDER_MARKED_TEST':
      return `Marked order ${input.entityId} as a test order`;
    case 'ORDER_UNMARKED_TEST':
      return `Unmarked order ${input.entityId} as a test order`;
    case 'REFUND_REQUESTED':
      return `Recorded refund request for ${input.entityId}`;
    case 'REFUND_PROCESSED':
      return `Completed refund for ${input.entityId}`;
    case 'RETURN_REQUESTED':
      return `Customer submitted return request (${input.entityId})`;
    case 'RETURN_APPROVED':
      return `Approved return request (${input.entityId})`;
    case 'RETURN_REJECTED':
      return `Rejected return request (${input.entityId})`;
    case 'RETURN_RECEIVED':
      return `Marked return package received (${input.entityId})`;
    case 'RETURN_COMPLETED':
      return `Completed return resolution (${input.entityId})`;
    case 'PRODUCT_CREATED':
      return `Added piece "${String(nv.name || input.entityId)}" to catalogue`;
    case 'PRODUCT_UPDATED':
      return `Updated piece "${String(nv.name || input.entityId)}"`;
    case 'PRODUCT_ARCHIVED':
      return `Archived piece ${input.entityId}`;
    case 'PRODUCT_DUPLICATED':
      return `Duplicated catalogue piece ${input.entityId}`;
    case 'PRODUCT_PERMANENT_DELETE':
      return `Permanently removed draft/test piece ${input.entityId}`;
    case 'BULK_PRICE_ADJUST':
      return `Applied bulk catalogue update across selected pieces`;
    case 'CATEGORY_CREATED':
      return `Created category "${String(nv.name || input.entityId)}"`;
    case 'CATEGORY_UPDATED':
      return `Updated category "${String(nv.name || input.entityId)}"`;
    case 'CATEGORY_MERGED':
      return `Merged category "${String(nv.sourceName || '')}" into "${String(nv.targetName || input.entityId)}"`;
    case 'COLLECTION_CREATED':
      return `Created collection "${String(nv.name || input.entityId)}"`;
    case 'COLLECTION_UPDATED':
      return `Updated collection "${String(nv.name || input.entityId)}"`;
    case 'COUPON_CREATED':
      return `Created promotion code ${String(nv.code || input.entityId)}`;
    case 'COUPON_UPDATED':
      return `Updated promotion code ${String(nv.code || input.entityId)}`;
    case 'QUOTE_CREATED':
      return `Created custom quote ${String(nv.quoteNumber || input.entityId)}`;
    case 'ENQUIRY_UPDATED':
      return `Updated enquiry ${input.entityId}${nv.status ? ` to ${humanizeEnquiryStatus(String(nv.status))}` : ''}`;
    case 'REVIEW_APPROVED':
    case 'REVIEW_REJECTED':
    case 'REVIEW_HIDDEN':
      return `Moderated customer review ${input.entityId}`;
    case 'SUBMIT_REVIEW':
      return `New customer review submitted for piece ${String(nv.productId || input.entityId)}`;
    case 'SETTINGS_UPDATED':
      return `Updated studio settings`;
    case 'SETTINGS_VPA_CHANGED':
      return `Updated studio UPI payment details`;
    case 'STORE_STATUS_CHANGED':
      return `Changed store status to ${String(nv.storeStatus || 'updated').toLowerCase()}`;
    case 'CONTENT_UPDATED':
      return `Updated storefront text & content`;
    case 'CONTENT_RESTORED':
      return `Restored previous storefront text & content`;
    case 'STAFF_CREATED':
      return `Created studio staff account (${String(nv.email || input.entityId)})`;
    case 'STAFF_UPDATED':
    case 'STAFF_ROLE_CHANGED':
      return `Updated staff member permissions (${input.entityId})`;
    case 'STAFF_DISABLED':
      return `Disabled studio staff access (${input.entityId})`;
    case 'STAFF_PASSWORD_RESET':
      return `Reset temporary password for staff account (${input.entityId})`;
    case 'ADMIN_2FA_ENABLED':
      return `Enabled two-factor verification on studio account`;
    case 'ADMIN_2FA_DISABLED':
      return `Turned off two-factor verification on studio account`;
    case 'ADMIN_PASSWORD_CHANGED':
      return `Updated studio sign-in password`;
    case 'ADMIN_SESSIONS_REVOKED_ALL':
      return `Signed out all active studio sessions`;
    case 'CUSTOMER_DATA_ANONYMIZED':
      return `Anonymized customer account data (${input.entityId})`;
    case 'TEST_DATA_CLEANUP':
      return `Cleaned up isolated test records`;
    default:
      if (input.entity === 'FUNNEL_EVENT') {
        return `Storefront event: ${input.action.replace(/_/g, ' ')} (${input.entityId})`;
      }
      return `${input.action.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())} on ${humanizeAuditEntity(input.entity)}`;
  }
}

export function formatActorSummary(input: {
  actorName?: string | null;
  actorRole?: string | null;
}): string {
  const name = input.actorName && input.actorName !== 'System' ? input.actorName : 'Studio System';
  const roleLabel = input.actorRole && input.actorRole !== 'SYSTEM' ? humanizeRole(input.actorRole) : '';
  return roleLabel ? `${name} (${roleLabel})` : name;
}
