import { sanitizeEmailHeader } from './outbox.js';

export type NotificationLifecycleEvent =
  | 'ORDER_CREATED_UPI_PENDING'
  | 'ORDER_CREATED_COD_CONFIRMED'
  | 'PAYMENT_UTR_SUBMITTED'
  | 'PAYMENT_VERIFIED_CONFIRMED'
  | 'PAYMENT_REJECTED'
  | 'ORDER_DISPATCHED'
  | 'ORDER_DELIVERED'
  | 'ORDER_CANCELLED'
  | 'CANCELLATION_REQUESTED'
  | 'DELIVERY_CARE_REVIEW';

export interface NotificationTemplateOrderItem {
  title: string;
  sku?: string;
  quantity: number;
  unitPricePaise?: number;
  totalPaise: number;
}

export interface RenderNotificationInput {
  eventType: NotificationLifecycleEvent | string;
  orderNumber: string;
  totalPaise: number;
  paymentMethod?: string | null;
  customerName?: string | null;
  hasUserAccount?: boolean;
  items?: NotificationTemplateOrderItem[];
  claimedUtr?: string | null;
  verifiedTransactionId?: string | null;
  courierName?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  reason?: string | null;
  hasSubmittedPaymentProof?: boolean;
  underReviewEtaText?: string | null;
  createdAt?: Date | string | null;
  storefrontOrigin: string;
  studioSupportPhone?: string | null;
}

export interface RenderedNotificationTemplates {
  eventType: NotificationLifecycleEvent;
  statusLabel: string;
  statusTone: 'pending' | 'review' | 'confirmed' | 'dispatched' | 'delivered' | 'warning' | 'cancelled';
  safeTrackUrl: string;
  emailSubject: string;
  emailHtml: string;
  emailText: string;
  whatsappMessage: string;
  whatsappMetaTemplateName: string;
  whatsappMetaBodyParams: string[];
  smsDltText: string;
  dltTemplateEnvKey: string;
  payloadPreview: string;
}

export function normalizeNotificationEventType(rawEvent: string): NotificationLifecycleEvent {
  const upper = String(rawEvent || '').trim().toUpperCase();
  switch (upper) {
    case 'ORDER_CREATED_UPI_PENDING':
      return 'ORDER_CREATED_UPI_PENDING';
    case 'ORDER_CREATED_COD_CONFIRMED':
      return 'ORDER_CREATED_COD_CONFIRMED';
    case 'PAYMENT_UTR_SUBMITTED':
      return 'PAYMENT_UTR_SUBMITTED';
    case 'PAYMENT_VERIFIED_CONFIRMED':
    case 'ORDER_CONFIRMED':
    case 'PAYMENT_CONFIRMED':
      return 'PAYMENT_VERIFIED_CONFIRMED';
    case 'PAYMENT_REJECTED':
      return 'PAYMENT_REJECTED';
    case 'ORDER_DISPATCHED':
    case 'DISPATCHED':
    case 'SHIPMENT_DISPATCHED':
      return 'ORDER_DISPATCHED';
    case 'ORDER_DELIVERED':
    case 'DELIVERED':
      return 'ORDER_DELIVERED';
    case 'ORDER_CANCELLED':
    case 'CANCELLED':
      return 'ORDER_CANCELLED';
    case 'CANCELLATION_REQUESTED':
      return 'CANCELLATION_REQUESTED';
    case 'DELIVERY_CARE_REVIEW':
      return 'DELIVERY_CARE_REVIEW';
    default:
      return 'PAYMENT_VERIFIED_CONFIRMED';
  }
}

export function maskUtrLast4(rawUtr?: string | null): string | null {
  const clean = String(rawUtr || '').replace(/\s+/g, '');
  if (!clean) return null;
  if (clean.length <= 4) return `••••${clean}`;
  return `••••••••${clean.slice(-4)}`;
}

export function normalizeIndianPhoneForMessaging(rawPhone?: string | null): string | null {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    return digits;
  }
  if (digits.length >= 10 && digits.length <= 15) {
    return digits;
  }
  return null;
}

export function buildSafeOrderPortalLink(origin: string, orderNumber: string): string {
  const cleanOrigin = String(origin || 'https://navacreations.in').replace(/\/+$/, '');
  return `${cleanOrigin}/track?order=${encodeURIComponent(orderNumber)}`;
}

export function formatInrAmount(paise: number): string {
  const safePaise = Number.isFinite(paise) ? Math.max(0, Math.round(paise)) : 0;
  return `₹${Math.round(safePaise / 100).toLocaleString('en-IN')}`;
}

export function formatIstDateTime(value?: Date | string | null): string {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) {
    return 'Recent IST';
  }
  return `${date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })} IST`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildWhatsappHelpUrl(supportPhone?: string | null, orderNumber?: string): string {
  const digits = normalizeIndianPhoneForMessaging(supportPhone) || '917204628513';
  const note = orderNumber
    ? `Namaste NAVA CREATIONS, I need assistance with Order ${orderNumber}.`
    : 'Namaste NAVA CREATIONS, I need help with my order.';
  return `https://wa.me/${digits}?text=${encodeURIComponent(note)}`;
}

function buildItemSummaryText(items: NotificationTemplateOrderItem[]): string {
  if (!items.length) return 'Handcrafted NAVA piece';
  const summary = items
    .slice(0, 3)
    .map((item) => `${item.title} x${item.quantity}`)
    .join(', ');
  return items.length > 3 ? `${summary} +${items.length - 3} more` : summary;
}

export function redactSensitiveText(text: string): string {
  return String(text || '')
    .replace(/([?&\s(]token=)[^&\s)"',}]+/gi, '$1[REDACTED]')
    .replace(/^(token=)[^&\s)"',}]+/gi, '$1[REDACTED]')
    .replace(/(guestAccessToken["']?\s*[:=]\s*["']?)[^\s"',})]+/gi, '$1[REDACTED]')
    .replace(/(?<!wa\.me\/)\b\d{12}\b/g, (digits) => `••••••••${digits.slice(-4)}`);
}

function capSms160(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= 160) return normalized;
  return `${normalized.slice(0, 157)}...`;
}

export function renderNotificationTemplates(
  input: RenderNotificationInput
): RenderedNotificationTemplates {
  const eventType = normalizeNotificationEventType(input.eventType);
  const customerName = sanitizeEmailHeader(input.customerName || 'Valued Patron', 80) || 'Valued Patron';
  const safeTrackUrl = buildSafeOrderPortalLink(input.storefrontOrigin, input.orderNumber);
  const supportWhatsappUrl = buildWhatsappHelpUrl(input.studioSupportPhone, input.orderNumber);
  const amountFormatted = formatInrAmount(input.totalPaise);
  const istTime = formatIstDateTime(input.createdAt);
  const items = Array.isArray(input.items)
    ? input.items.map((item) => ({
        ...item,
        title: String(item.title || 'Handcrafted piece').slice(0, 120),
        sku: item.sku ? String(item.sku).slice(0, 48) : undefined,
      }))
    : [];
  const itemSummary = buildItemSummaryText(items);
  const maskedUtr = maskUtrLast4(input.verifiedTransactionId || input.claimedUtr);
  const etaText = (input.underReviewEtaText || '2 to 4 business hours').trim().slice(0, 80);
  const courierName = sanitizeEmailHeader(input.courierName || 'Insured Courier Partner', 60);
  const trackingNumber = sanitizeEmailHeader(input.trackingNumber || '', 60);
  const safeReason = String(input.reason || '').replace(/[\r\n\0]+/g, ' ').trim().slice(0, 280);

  let statusLabel = 'Update';
  let statusTone: RenderedNotificationTemplates['statusTone'] = 'confirmed';
  let emailSubject = `Order Update — ${input.orderNumber} | NAVA CREATIONS`;
  let headline = `Order ${input.orderNumber}`;
  let leadCopy = '';
  let actionHint = '';
  let whatsappMessage = '';
  let whatsappMetaTemplateName = 'nava_order_update';
  let smsRaw = '';
  let dltTemplateEnvKey = `SMS_DLT_TEMPLATE_ID_${eventType}`;

  switch (eventType) {
    case 'ORDER_CREATED_UPI_PENDING':
      statusLabel = 'Awaiting Your UPI Payment';
      statusTone = 'pending';
      emailSubject = `Complete Payment for Order ${input.orderNumber} (${amountFormatted}) — NAVA CREATIONS`;
      headline = 'Complete Payment to Confirm Your Order';
      leadCopy = `Namaste ${customerName}, your pieces for Order ${input.orderNumber} (${amountFormatted}) are reserved while you finish your UPI payment and submit your 12-digit UTR on your order screen.`;
      actionHint = 'Your order is not confirmed yet. Once you pay via UPI and share your 12-digit UTR, our Bengaluru studio verifies bank credit within ' + etaText + '.';
      whatsappMessage =
        `Namaste ${customerName},\n\n` +
        `Your NAVA CREATIONS order ${input.orderNumber} (${amountFormatted}) is saved and awaiting your UPI payment.\n` +
        `Pieces: ${itemSummary}\n\n` +
        `Complete payment & enter your 12-digit UTR to confirm your order. Our studio verifies within ${etaText}.\n` +
        `Track anytime: ${safeTrackUrl}`;
      whatsappMetaTemplateName = 'nava_order_upi_pending';
      smsRaw = `NAVA CREATIONS: Order ${input.orderNumber} (${amountFormatted}) awaits UPI payment & 12-digit UTR. Track: ${safeTrackUrl}`;
      break;

    case 'ORDER_CREATED_COD_CONFIRMED':
      statusLabel = 'Order Confirmed (Cash on Delivery)';
      statusTone = 'confirmed';
      emailSubject = `Order Confirmed — ${input.orderNumber} (${amountFormatted}) | NAVA CREATIONS`;
      headline = 'Your Handcrafted Order is Confirmed';
      leadCopy = `Namaste ${customerName}, thank you for choosing NAVA CREATIONS. Your Cash on Delivery order ${input.orderNumber} for ${amountFormatted} is confirmed and queued with our Bengaluru artisans.`;
      actionHint = 'Please keep exact cash or UPI ready upon courier delivery.';
      whatsappMessage =
        `Namaste ${customerName},\n\n` +
        `Your Cash on Delivery order ${input.orderNumber} (${amountFormatted}) is CONFIRMED with NAVA CREATIONS Bengaluru.\n` +
        `Pieces: ${itemSummary}\n` +
        `Track status: ${safeTrackUrl}`;
      whatsappMetaTemplateName = 'nava_order_cod_confirmed';
      smsRaw = `NAVA CREATIONS: COD Order ${input.orderNumber} (${amountFormatted}) confirmed. Handcrafting begins shortly. Track: ${safeTrackUrl}`;
      break;

    case 'PAYMENT_UTR_SUBMITTED':
      statusLabel = 'Payment Under Verification';
      statusTone = 'review';
      emailSubject = `Payment Reference Received — ${input.orderNumber} | NAVA CREATIONS`;
      headline = 'Payment Under Studio Verification';
      leadCopy = `Namaste ${customerName}, we have received your payment reference${maskedUtr ? ` (${maskedUtr})` : ''} for Order ${input.orderNumber} (${amountFormatted}).`;
      actionHint = `Our Bengaluru studio reconciles incoming bank transfers manually and confirms within ${etaText}. Your order will be marked confirmed once verified.`;
      whatsappMessage =
        `Namaste ${customerName},\n\n` +
        `We received payment reference${maskedUtr ? ` (${maskedUtr})` : ''} for Order ${input.orderNumber} (${amountFormatted}).\n` +
        `Status: Payment Under Verification (usually verified within ${etaText}).\n` +
        `Track status: ${safeTrackUrl}`;
      whatsappMetaTemplateName = 'nava_payment_utr_submitted';
      smsRaw = `NAVA CREATIONS: UTR${maskedUtr ? ` ${maskedUtr}` : ''} received for ${input.orderNumber}. Verification takes ${etaText}. Track: ${safeTrackUrl}`;
      break;

    case 'PAYMENT_VERIFIED_CONFIRMED':
      statusLabel = 'Order Confirmed — Preparing Your Jewellery';
      statusTone = 'confirmed';
      emailSubject = `Payment Verified & Order Confirmed — ${input.orderNumber} | NAVA CREATIONS`;
      headline = 'Order Confirmed — Preparing Your Jewellery';
      leadCopy = `Namaste ${customerName}, our studio has verified your payment${maskedUtr ? ` (${maskedUtr})` : ''} of ${amountFormatted} for Order ${input.orderNumber}.`;
      actionHint = 'Our Bengaluru artisans are now preparing and quality-checking your keepsake box for insured dispatch.';
      whatsappMessage =
        `Namaste ${customerName},\n\n` +
        `Payment verified! Your NAVA CREATIONS order ${input.orderNumber} (${amountFormatted}) is now CONFIRMED.\n` +
        `Pieces: ${itemSummary}\n` +
        `Our Bengaluru studio is preparing your jewellery. Track updates: ${safeTrackUrl}`;
      whatsappMetaTemplateName = 'nava_payment_verified_confirmed';
      smsRaw = `NAVA CREATIONS: Payment verified for ${input.orderNumber} (${amountFormatted}). Order confirmed & being crafted! ${safeTrackUrl}`;
      break;

    case 'PAYMENT_REJECTED':
      statusLabel = 'Payment Reference Not Verified';
      statusTone = 'warning';
      emailSubject = `Action Required: Payment Verification Issue on ${input.orderNumber} | NAVA CREATIONS`;
      headline = 'Payment Reference Could Not Be Verified';
      leadCopy = `Namaste ${customerName}, our studio could not match the submitted payment reference${maskedUtr ? ` (${maskedUtr})` : ''} for Order ${input.orderNumber} in our bank statement.`;
      actionHint = `${safeReason ? `Studio note: ${safeReason}. ` : ''}If money was debited from your bank account, please message our Bengaluru studio concierge on WhatsApp with your bank screenshot so we can assist immediately.`;
      whatsappMessage =
        `Namaste ${customerName},\n\n` +
        `We could not verify payment reference${maskedUtr ? ` (${maskedUtr})` : ''} for Order ${input.orderNumber}.\n` +
        (safeReason ? `Reason: ${safeReason}\n` : '') +
        `If debited, please share your payment screenshot on studio WhatsApp for quick help.\n` +
        `Check details: ${safeTrackUrl}`;
      whatsappMetaTemplateName = 'nava_payment_rejected';
      smsRaw = `NAVA CREATIONS: Payment ref on ${input.orderNumber} not verified. Reply on studio WhatsApp if debited. Info: ${safeTrackUrl}`;
      break;

    case 'ORDER_DISPATCHED':
      statusLabel = 'Dispatched from Bengaluru Studio';
      statusTone = 'dispatched';
      emailSubject = `Dispatched: Order ${input.orderNumber}${trackingNumber ? ` (${trackingNumber})` : ''} — NAVA CREATIONS`;
      headline = 'Your Jewellery Box Has Been Dispatched';
      leadCopy = `Namaste ${customerName}, your NAVA CREATIONS order ${input.orderNumber} has left our Bengaluru studio via ${courierName}${trackingNumber ? ` (AWB: ${trackingNumber})` : ''}.`;
      actionHint = input.trackingUrl
        ? `Courier tracking link: ${input.trackingUrl}`
        : 'Track shipment milestones anytime using your Order Number below.';
      whatsappMessage =
        `Namaste ${customerName},\n\n` +
        `Your NAVA CREATIONS order ${input.orderNumber} has been DISPATCHED!\n` +
        `Courier: ${courierName}\n` +
        (trackingNumber ? `AWB / Tracking ID: ${trackingNumber}\n` : '') +
        (input.trackingUrl ? `Courier Link: ${input.trackingUrl}\n` : '') +
        `Order Tracker: ${safeTrackUrl}`;
      whatsappMetaTemplateName = 'nava_order_dispatched';
      smsRaw = `NAVA CREATIONS: Order ${input.orderNumber} dispatched via ${courierName}${trackingNumber ? ` AWB ${trackingNumber}` : ''}. Track: ${safeTrackUrl}`;
      break;

    case 'ORDER_DELIVERED':
      statusLabel = 'Delivered';
      statusTone = 'delivered';
      emailSubject = `Delivered: Order ${input.orderNumber} — NAVA CREATIONS`;
      headline = 'Your NAVA Jewellery Has Arrived';
      leadCopy = `Namaste ${customerName}, your order ${input.orderNumber} has been marked delivered. We hope your handcrafted bangles bring joy to your celebration.`;
      actionHint = 'Store bangles in the velvet box away from perfumes and moisture to preserve the 22K finish.';
      whatsappMessage =
        `Namaste ${customerName},\n\n` +
        `Your NAVA CREATIONS order ${input.orderNumber} has been delivered! Keep away from perfume & moisture to preserve gold plating.\n` +
        `View order: ${safeTrackUrl}`;
      whatsappMetaTemplateName = 'nava_order_delivered';
      smsRaw = `NAVA CREATIONS: Order ${input.orderNumber} delivered! Care tips & details: ${safeTrackUrl}`;
      break;

    case 'DELIVERY_CARE_REVIEW':
      statusLabel = 'Delivered — Care & Review';
      statusTone = 'delivered';
      emailSubject = `Jewellery Care & Review for ${input.orderNumber} — NAVA CREATIONS`;
      headline = 'Caring for Your Handcrafted Pieces';
      leadCopy = `Namaste ${customerName}, thank you for celebrating with NAVA CREATIONS (Order ${input.orderNumber}).`;
      actionHint = 'Wipe gently with a soft dry cloth after wear and store individually in your keepsake box.';
      whatsappMessage = `Namaste ${customerName}, thank you for your NAVA CREATIONS order ${input.orderNumber}. Track details: ${safeTrackUrl}`;
      whatsappMetaTemplateName = 'nava_delivery_care';
      smsRaw = `NAVA CREATIONS: Thank you for Order ${input.orderNumber}! Care guide & review: ${safeTrackUrl}`;
      break;

    case 'CANCELLATION_REQUESTED':
      statusLabel = 'Cancellation Request Received';
      statusTone = 'warning';
      emailSubject = `Cancellation Request Received — ${input.orderNumber} | NAVA CREATIONS`;
      headline = 'Cancellation Request Received';
      leadCopy = `Namaste ${customerName}, we have logged your cancellation request for Order ${input.orderNumber}${safeReason ? ` ("${safeReason}")` : ''}.`;
      actionHint = input.hasSubmittedPaymentProof
        ? 'Because a payment reference was already submitted, our Bengaluru studio will check bank settlement and process any applicable refund within 3 to 5 business days.'
        : 'Our studio team will confirm cancellation shortly.';
      whatsappMessage =
        `Namaste ${customerName},\n\n` +
        `We received your cancellation request for Order ${input.orderNumber}.\n` +
        (input.hasSubmittedPaymentProof
          ? 'Since a payment reference was submitted, our studio is verifying bank credit and any refund will follow within 3-5 business days.\n'
          : '') +
        `Track status: ${safeTrackUrl}`;
      whatsappMetaTemplateName = 'nava_cancellation_requested';
      smsRaw = `NAVA CREATIONS: Cancellation request logged for ${input.orderNumber}. Studio will update after bank review. ${safeTrackUrl}`;
      break;

    case 'ORDER_CANCELLED':
      statusLabel = 'Order Cancelled';
      statusTone = 'cancelled';
      emailSubject = `Order Cancelled — ${input.orderNumber} | NAVA CREATIONS`;
      headline = 'Your Order Has Been Cancelled';
      leadCopy = `Namaste ${customerName}, Order ${input.orderNumber} (${amountFormatted}) has been cancelled.${safeReason ? ` Reason: ${safeReason}.` : ''}`;
      actionHint = input.hasSubmittedPaymentProof
        ? 'If your payment transfer succeeded, our Bengaluru studio team will initiate your refund to your original source / bank account within 3 to 5 business days.'
        : 'Reserved pieces have been released. No further action is required from you.';
      whatsappMessage =
        `Namaste ${customerName},\n\n` +
        `Order ${input.orderNumber} (${amountFormatted}) with NAVA CREATIONS has been cancelled.\n` +
        (safeReason ? `Reason: ${safeReason}\n` : '') +
        (input.hasSubmittedPaymentProof
          ? 'Refund note: If a payment was completed, refund processing takes 3-5 business days.\n'
          : '') +
        `Track status: ${safeTrackUrl}`;
      whatsappMetaTemplateName = 'nava_order_cancelled';
      smsRaw = `NAVA CREATIONS: Order ${input.orderNumber} cancelled.${input.hasSubmittedPaymentProof ? ' Refunds take 3-5 working days.' : ''} ${safeTrackUrl}`;
      break;
  }

  const badgeColors: Record<RenderedNotificationTemplates['statusTone'], { bg: string; fg: string; border: string }> = {
    pending: { bg: '#FFF7ED', fg: '#9A3412', border: '#FDBA74' },
    review: { bg: '#FEF3C7', fg: '#92400E', border: '#FCD34D' },
    confirmed: { bg: '#ECFDF5', fg: '#065F46', border: '#6EE7B7' },
    dispatched: { bg: '#EFF6FF', fg: '#1E40AF', border: '#93C5FD' },
    delivered: { bg: '#ECFDF5', fg: '#065F46', border: '#6EE7B7' },
    warning: { bg: '#FEF2F2', fg: '#991B1B', border: '#FCA5A5' },
    cancelled: { bg: '#F5F5F4', fg: '#44403C', border: '#D6D3D1' },
  };
  const pill = badgeColors[statusTone];

  const itemsRowsHtml = items.length
    ? items
        .map(
          (item) => `
            <tr>
              <td style="padding:8px 0;border-bottom:1px solid #EFE7DC;font-size:13px;color:#292524;">
                ${escapeHtml(item.title)}${item.sku ? ` <span style="color:#78716C;font-size:12px;">(${escapeHtml(item.sku)})</span>` : ''} &times; ${item.quantity}
              </td>
              <td align="right" style="padding:8px 0;border-bottom:1px solid #EFE7DC;font-size:13px;font-weight:600;color:#292524;">
                ${escapeHtml(formatInrAmount(item.totalPaise || (item.unitPricePaise || 0) * item.quantity))}
              </td>
            </tr>`
        )
        .join('')
    : '';

  const dispatchBlockHtml =
    eventType === 'ORDER_DISPATCHED' && (courierName || trackingNumber)
      ? `<div style="margin-top:16px;padding:12px 14px;background:#EFF6FF;border:1px solid #BFDBFE;border-radius:8px;font-size:13px;color:#1E3A8A;">
          <strong>Courier Partner:</strong> ${escapeHtml(courierName)}<br/>
          ${trackingNumber ? `<strong>AWB / Tracking ID:</strong> <span style="font-family:monospace;">${escapeHtml(trackingNumber)}</span><br/>` : ''}
          ${input.trackingUrl ? `<a href="${escapeHtml(input.trackingUrl)}" style="color:#1D4ED8;font-weight:600;">Open Courier Tracking &rarr;</a>` : ''}
        </div>`
      : '';

  const maskedUtrHtml = maskedUtr
    ? `<p style="margin:8px 0 0;font-size:12px;color:#57534E;">Payment Reference: <span style="font-family:monospace;font-weight:600;">${escapeHtml(maskedUtr)}</span></p>`
    : '';

  const emailHtml = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:24px 12px;background:#FBF8F3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1C1917;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E7DFD3;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="background:#5C1426;padding:20px 24px;text-align:center;">
        <div style="font-family:Georgia,serif;font-size:20px;letter-spacing:2px;color:#FBF8F3;font-weight:600;">NAVA CREATIONS</div>
        <div style="font-size:11px;letter-spacing:2px;color:#E7CFC3;margin-top:4px;">BENGALURU &bull; ATELIER</div>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <div style="display:inline-block;padding:4px 12px;border-radius:999px;background:${pill.bg};color:${pill.fg};border:1px solid ${pill.border};font-size:12px;font-weight:600;margin-bottom:12px;">
          ${escapeHtml(statusLabel)}
        </div>
        <h1 style="margin:0 0 10px;font-family:Georgia,serif;font-size:22px;font-weight:500;color:#1C1917;">
          ${escapeHtml(headline)}
        </h1>
        <p style="margin:0;font-size:14px;line-height:1.6;color:#44403C;">${escapeHtml(leadCopy)}</p>
        <p style="margin:10px 0 0;font-size:13px;line-height:1.6;color:#57534E;">${escapeHtml(actionHint)}</p>
        ${maskedUtrHtml}
        ${dispatchBlockHtml}
        <div style="margin-top:20px;padding:14px 16px;background:#FBF8F3;border:1px solid #EFE7DC;border-radius:10px;">
          <div style="font-size:12px;color:#78716C;margin-bottom:6px;">
            <strong>Order Number:</strong> <span style="font-family:monospace;color:#1C1917;">${escapeHtml(input.orderNumber)}</span> &bull; ${escapeHtml(istTime)}
          </div>
          ${itemsRowsHtml ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${itemsRowsHtml}</table>` : ''}
          <div style="margin-top:10px;display:flex;justify-content:space-between;font-size:14px;font-weight:700;color:#5C1426;">
            <span>Total</span>
            <span style="margin-left:auto;">${escapeHtml(amountFormatted)}</span>
          </div>
        </div>
        <div style="margin-top:22px;text-align:center;">
          <a href="${escapeHtml(safeTrackUrl)}" style="display:inline-block;padding:12px 24px;background:#5C1426;color:#FFFFFF;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;">
            Track Your Order
          </a>
        </div>
        <p style="margin:18px 0 0;font-size:12px;color:#78716C;text-align:center;">
          Questions? <a href="${escapeHtml(supportWhatsappUrl)}" style="color:#5C1426;font-weight:600;">Chat with our Bengaluru studio on WhatsApp</a>
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const emailText = [
    'NAVA CREATIONS — BENGALURU ATELIER',
    `Status: ${statusLabel}`,
    `Order Number: ${input.orderNumber} (${istTime})`,
    `Total: ${amountFormatted}`,
    maskedUtr ? `Payment Reference: ${maskedUtr}` : null,
    '',
    leadCopy,
    actionHint,
    items.length ? `\nItems: ${itemSummary}` : null,
    eventType === 'ORDER_DISPATCHED' && trackingNumber
      ? `\nCourier: ${courierName} | AWB: ${trackingNumber}${input.trackingUrl ? ` (${input.trackingUrl})` : ''}`
      : null,
    '',
    `Track your order securely: ${safeTrackUrl}`,
    `Studio WhatsApp Concierge: ${supportWhatsappUrl}`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  const safeWhatsappMessage = redactSensitiveText(whatsappMessage);
  const safeEmailText = redactSensitiveText(emailText);
  const smsDltText = capSms160(redactSensitiveText(smsRaw));
  const payloadPreview = redactSensitiveText(`[${statusLabel}] ${emailSubject} — ${itemSummary}`).slice(0, 240);

  return {
    eventType,
    statusLabel,
    statusTone,
    safeTrackUrl,
    emailSubject: sanitizeEmailHeader(redactSensitiveText(emailSubject), 180),
    emailHtml: redactSensitiveText(emailHtml),
    emailText: safeEmailText,
    whatsappMessage: safeWhatsappMessage,
    whatsappMetaTemplateName,
    whatsappMetaBodyParams: [
      customerName,
      input.orderNumber,
      amountFormatted,
      statusLabel,
      safeTrackUrl,
    ],
    smsDltText,
    dltTemplateEnvKey,
    payloadPreview,
  };
}
