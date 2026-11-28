/**
 * Shared copy guard for customer-facing storefront pages and studio admin pages.
 * Fails browser and static audits if internal engineering jargon or raw uppercase
 * system codes appear in visible text.
 */

export interface BannedCopyRule {
  id: string;
  label: string;
  pattern: RegExp;
}

export const BANNED_COPY_RULES: BannedCopyRule[] = [
  { id: 'sovereign', label: 'Sovereign', pattern: /\bsovereign\b/i },
  { id: 'zero-mdr', label: 'Zero-MDR / Zero MDR', pattern: /\bzero[-\s]mdr\b/i },
  { id: 'server-authoritative', label: 'server-authoritative', pattern: /server-authoritative/i },
  { id: 'integer-paise', label: 'integer paise', pattern: /integer\s+paise/i },
  { id: 'paise', label: 'paise', pattern: /\bpaise\b/i },
  { id: 'image-storage-service', label: 'ImageStorageService', pattern: /ImageStorageService/i },
  { id: 'mock', label: 'Mock', pattern: /\bmock\b/i },
  { id: 'abstraction', label: 'abstraction', pattern: /\babstraction\b/i },
  { id: 'orders-verified-instantly', label: 'orders verified instantly', pattern: /orders\s+verified\s+instantly/i },
  { id: 'verified-instantly', label: 'verified instantly', pattern: /verified\s+instantly/i },
  { id: 'instant-settlement', label: 'instant settlement', pattern: /instant\s+settlement/i },
  { id: 'npci-direct', label: 'NPCI direct / Direct NPCI', pattern: /(?:npci\s+direct|direct\s+npci)/i },
  { id: 'payload', label: 'payload', pattern: /\bpayload\b/i },
  { id: 'enum', label: 'enum', pattern: /\benum\b/i },
  { id: 'raw-role-admin', label: 'Role: ADMIN / SUPER ADMIN', pattern: /Role:\s*ADMIN\b|•\s*SUPER ADMIN\b|\bSUPER_ADMIN\b|\bSTORE_MANAGER\b|\bORDER_OPERATOR\b|\bCATALOG_EDITOR\b/ },
  { id: 'raw-status-initiated', label: 'INITIATED', pattern: /\bINITIATED\b/ },
  { id: 'raw-status-pending-collection', label: 'PENDING_COLLECTION', pattern: /\bPENDING_COLLECTION\b/ },
  { id: 'raw-status-awaiting-verification', label: 'AWAITING_PAYMENT_VERIFICATION', pattern: /\bAWAITING_PAYMENT_VERIFICATION\b/ },
  { id: 'raw-status-delivered', label: 'DELIVERED', pattern: /\bDELIVERED\b/ },
  { id: 'raw-status-processing', label: 'PROCESSING', pattern: /\bPROCESSING\b/ },
  { id: 'raw-status-confirmed', label: 'PAYMENT_CONFIRMED / CONFIRMED', pattern: /\b(?:PAYMENT_CONFIRMED|CONFIRMED)\b/ },
  { id: 'raw-status-shipped', label: 'SHIPPED', pattern: /\bSHIPPED\b/ },
  { id: 'raw-status-cancelled', label: 'CANCELLED', pattern: /\bCANCELLED\b/ },
  { id: 'raw-status-published', label: 'PUBLISHED / DRAFT / ARCHIVED', pattern: /\b(?:PUBLISHED|ARCHIVED)\b/ },
];

export const BANNED_ANALYTICS_CLAIMS: RegExp[] = [
  /\b82%/,
  /\b83%/,
  /\b4\.8x\b/i,
  /\b310\b/,
  /\bbenchmark\b/i,
];

export function findCopyGuardViolations(visibleText: string): Array<{ id: string; label: string; sample: string }> {
  const normalized = visibleText || '';
  const hits: Array<{ id: string; label: string; sample: string }> = [];
  for (const rule of BANNED_COPY_RULES) {
    const m = normalized.match(rule.pattern);
    if (m) {
      hits.push({ id: rule.id, label: rule.label, sample: m[0] });
    }
  }
  return hits;
}
