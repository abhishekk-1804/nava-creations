import { describe, expect, it } from 'vitest';
import {
  renderNotificationTemplates,
  maskUtrLast4,
  normalizeIndianPhoneForMessaging,
  buildSafeOrderPortalLink,
  redactSensitiveText,
  type NotificationLifecycleEvent,
} from '../src/notifications/templates.js';

describe('Multi-Channel Notification Templates & Redaction', () => {
  const baseOrder = {
    orderNumber: 'NAV-261214-0099',
    totalPaise: 349900,
    customerName: 'Aarohi Rao',
    items: [
      {
        title: 'Regal Kundan Bridal Chuda & Kada Set (Size 2.8)',
        sku: 'NAV-BDL-KDN-001-28',
        quantity: 1,
        unitPricePaise: 349900,
        totalPaise: 349900,
      },
    ],
    storefrontOrigin: 'https://navacreations.in',
    studioSupportPhone: '+91 72046 28513',
  };

  it('keeps UPI pending notifications explicitly unconfirmed and uses safe /track?order= links', () => {
    const out = renderNotificationTemplates({
      ...baseOrder,
      eventType: 'ORDER_CREATED_UPI_PENDING',
      paymentMethod: 'UPI_QR',
    });

    expect(out.eventType).toBe('ORDER_CREATED_UPI_PENDING');
    expect(out.statusLabel).toBe('Awaiting Your UPI Payment');
    expect(out.emailSubject.toLowerCase()).not.toContain('order confirmed');
    expect(out.whatsappMessage.toLowerCase()).not.toContain('order is confirmed');
    expect(out.smsDltText.length).toBeLessThanOrEqual(160);
    expect(out.safeTrackUrl).toBe('https://navacreations.in/track?order=NAV-261214-0099');
    expect(out.safeTrackUrl).not.toContain('token=');
  });

  it('masks 12-digit UTRs across email, WhatsApp, SMS, and payload preview', () => {
    const rawUtr = '432198765432';
    const out = renderNotificationTemplates({
      ...baseOrder,
      eventType: 'PAYMENT_UTR_SUBMITTED',
      claimedUtr: rawUtr,
    });

    expect(maskUtrLast4(rawUtr)).toBe('••••••••5432');
    for (const text of [
      out.emailSubject,
      out.emailHtml,
      out.emailText,
      out.whatsappMessage,
      out.smsDltText,
      out.payloadPreview,
    ]) {
      expect(text).not.toContain(rawUtr);
      expect(text).not.toContain('guestAccessToken');
    }
    expect(out.emailText).toContain('••••••••5432');
    expect(out.whatsappMessage).toContain('••••••••5432');
  });

  it('renders honest DLT SMS <= 160 chars across every lifecycle event with zero leaked tokens', () => {
    const events: NotificationLifecycleEvent[] = [
      'ORDER_CREATED_UPI_PENDING',
      'ORDER_CREATED_COD_CONFIRMED',
      'PAYMENT_UTR_SUBMITTED',
      'PAYMENT_VERIFIED_CONFIRMED',
      'PAYMENT_REJECTED',
      'ORDER_DISPATCHED',
      'ORDER_DELIVERED',
      'ORDER_CANCELLED',
      'CANCELLATION_REQUESTED',
      'DELIVERY_CARE_REVIEW',
    ];

    for (const eventType of events) {
      const rendered = renderNotificationTemplates({
        ...baseOrder,
        eventType,
        claimedUtr: '551122334455',
        courierName: 'BlueDart Express',
        trackingNumber: 'BD99887766IN',
        trackingUrl: 'https://www.bluedart.com/tracking?awb=BD99887766IN',
        reason: 'Customer requested cancellation (token=secret123)',
        hasSubmittedPaymentProof: true,
      });

      expect(rendered.smsDltText.length).toBeLessThanOrEqual(160);
      expect(rendered.emailHtml).toContain('NAVA CREATIONS');
      expect(rendered.emailText).not.toContain('secret123');
      expect(rendered.emailText).not.toContain('551122334455');
      expect(rendered.whatsappMessage).not.toContain('secret123');
      expect(rendered.payloadPreview).not.toContain('secret123');
    }
  });

  it('normalizes Indian mobile numbers cleanly and redacts tokens/12-digit UTRs', () => {
    expect(normalizeIndianPhoneForMessaging('9845000001')).toBe('919845000001');
    expect(normalizeIndianPhoneForMessaging('+91 98450-00001')).toBe('919845000001');
    expect(normalizeIndianPhoneForMessaging('123')).toBeNull();
    expect(buildSafeOrderPortalLink('https://navacreations.in/', 'NAV-01')).toBe(
      'https://navacreations.in/track?order=NAV-01'
    );
    expect(redactSensitiveText('Visit /track?token=abc123&utr=412345678901 or https://wa.me/917204628513?text=hi')).toBe(
      'Visit /track?token=[REDACTED]&utr=••••••••8901 or https://wa.me/917204628513?text=hi'
    );
  });
});
