import { formatWhatsAppNumber, isValidIndianMobile } from './format-utils';

export const DEFAULT_WHATSAPP_TEMPLATES = {
  whatsappOrderConfirmTemplate:
    'Namaste {customerName}, thank you for choosing NAVA Creations! Your order {orderNumber} (Total: {total}) is confirmed and being handcrafted at our Bengaluru studio.',
  whatsappPaymentReminderTemplate:
    'Namaste {customerName}, gentle reminder from NAVA Creations regarding payment of {total} for order {orderNumber}. Share your UTR here once transferred.',
  whatsappShippingUpdateTemplate:
    'Namaste {customerName}, exciting update from NAVA Creations! Your order {orderNumber} has been dispatched{tracking}.',
  whatsappEnquiryFollowUpTemplate:
    'Namaste {customerName}, following up from NAVA Creations on your bespoke bangle enquiry {enquiryNumber}. Would you like assistance with bangle sizes or motifs?',
} as const;

export interface ConciergeTemplateVars {
  customerName?: string | null;
  orderNumber?: string | null;
  total?: string | null;
  tracking?: string | null;
  enquiryNumber?: string | null;
}

const MAX_TEMPLATE_LEN = 600;

export function sanitizeTemplateText(value: unknown, fallback: string): string {
  const clean = String(value ?? '').replace(/[<>]/g, '').trim().slice(0, MAX_TEMPLATE_LEN);
  return clean || fallback;
}

/**
 * Renders a studio WhatsApp concierge deep-link (`https://wa.me/91<10Digits>?text=...`)
 * strictly using safe non-sensitive placeholders and URL encoding.
 */
export function buildWhatsAppConciergeUrl(
  phone: string | null | undefined,
  template: string,
  vars: ConciergeTemplateVars
): string | null {
  if (!phone || !isValidIndianMobile(phone)) {
    const formatted = formatWhatsAppNumber(phone);
    if (!/^\d{10,15}$/.test(formatted)) return null;
  }
  const waTarget = formatWhatsAppNumber(phone);
  if (!/^\d{10,15}$/.test(waTarget)) return null;

  const safeName = (vars.customerName || 'Guest').replace(/[\r\n]/g, ' ').trim().slice(0, 80);
  const safeOrder = (vars.orderNumber || '').replace(/[\r\n]/g, '').trim().slice(0, 40);
  const safeTotal = (vars.total || '').replace(/[\r\n]/g, '').trim().slice(0, 30);
  const safeTracking = vars.tracking ? ` (AWB: ${String(vars.tracking).replace(/[\r\n]/g, '').trim().slice(0, 60)})` : '';
  const safeEnquiry = (vars.enquiryNumber || '').replace(/[\r\n]/g, '').trim().slice(0, 40);

  const rendered = template
    .replace(/\{customerName\}/g, safeName)
    .replace(/\{orderNumber\}/g, safeOrder)
    .replace(/\{total\}/g, safeTotal)
    .replace(/\{tracking\}/g, safeTracking)
    .replace(/\{enquiryNumber\}/g, safeEnquiry)
    .trim();

  return `https://wa.me/${waTarget}?text=${encodeURIComponent(rendered)}`;
}
