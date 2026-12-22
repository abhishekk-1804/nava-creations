import { describe, it, expect } from 'vitest';
import {
  computeOutboxRetryDelayMs,
  shouldAttachReceiptPdf,
  evaluateStaleSuppression,
  sanitizeEmailHeader,
  suggestEmailTypoCorrection,
  renderNotificationTemplates,
} from '../src/index.js';

describe('V5 Part B — Notification Outbox Pure Rules', () => {
  it('computes exponential retry backoff schedule (2m -> 10m -> 30m)', () => {
    expect(computeOutboxRetryDelayMs(1)).toBe(2 * 60 * 1000);
    expect(computeOutboxRetryDelayMs(2)).toBe(10 * 60 * 1000);
    expect(computeOutboxRetryDelayMs(3)).toBe(30 * 60 * 1000);
    expect(computeOutboxRetryDelayMs(9)).toBe(30 * 60 * 1000);
  });

  it('enforces final-bill PDF receipt attachment eligibility rules', () => {
    // UPI / Bank Transfer: ONLY on PAYMENT_VERIFIED_CONFIRMED
    expect(shouldAttachReceiptPdf('PAYMENT_VERIFIED_CONFIRMED', 'UPI_MERCHANT_QR')).toBe(true);
    expect(shouldAttachReceiptPdf('PAYMENT_VERIFIED_CONFIRMED', 'NET_BANKING_DIRECT')).toBe(true);
    expect(shouldAttachReceiptPdf('ORDER_CREATED_UPI_PENDING', 'UPI_MERCHANT_QR')).toBe(false);
    expect(shouldAttachReceiptPdf('PAYMENT_UTR_SUBMITTED', 'UPI_MERCHANT_QR')).toBe(false);
    expect(shouldAttachReceiptPdf('ORDER_DISPATCHED', 'UPI_MERCHANT_QR')).toBe(false);

    // COD: ONLY on ORDER_DISPATCHED or ORDER_DELIVERED
    expect(shouldAttachReceiptPdf('ORDER_CREATED_COD_CONFIRMED', 'COD')).toBe(false);
    expect(shouldAttachReceiptPdf('ORDER_DISPATCHED', 'COD')).toBe(true);
    expect(shouldAttachReceiptPdf('ORDER_DELIVERED', 'COD')).toBe(true);
  });

  it('suppresses stale/superseded outbox events accurately', () => {
    expect(
      evaluateStaleSuppression('ORDER_CREATED_UPI_PENDING', { status: 'PAYMENT_CONFIRMED', paymentState: 'paid' })
        .suppressed
    ).toBe(true);
    expect(
      evaluateStaleSuppression('ORDER_CREATED_UPI_PENDING', {
        status: 'AWAITING_PAYMENT_VERIFICATION',
        paymentState: 'awaiting_payment',
        paymentStatus: 'INITIATED',
      }).suppressed
    ).toBe(false);
    expect(
      evaluateStaleSuppression('ORDER_CREATED_UPI_PENDING', {
        status: 'AWAITING_PAYMENT_VERIFICATION',
        paymentState: 'awaiting_payment',
        paymentStatus: 'AWAITING_VERIFICATION',
      }).suppressed
    ).toBe(true);
    expect(
      evaluateStaleSuppression('ORDER_CREATED_UPI_PENDING', { status: 'AWAITING_PAYMENT_VERIFICATION', paymentState: 'under_review' })
        .suppressed
    ).toBe(true);
    expect(
      evaluateStaleSuppression('ORDER_CREATED_UPI_PENDING', { status: 'CANCELLED', paymentState: 'failed' })
        .suppressed
    ).toBe(true);
    expect(
      evaluateStaleSuppression('ORDER_CREATED_UPI_PENDING', { status: 'PENDING_PAYMENT', paymentState: 'awaiting_payment' })
        .suppressed
    ).toBe(false);

    expect(
      evaluateStaleSuppression('PAYMENT_UTR_SUBMITTED', { status: 'CANCELLED', paymentState: 'failed' }).suppressed
    ).toBe(true);
    expect(
      evaluateStaleSuppression('PAYMENT_UTR_SUBMITTED', { status: 'PAYMENT_CONFIRMED', paymentState: 'paid' }).suppressed
    ).toBe(true);

    expect(
      evaluateStaleSuppression('PAYMENT_VERIFIED_CONFIRMED', { status: 'CANCELLED', paymentState: 'refund_pending' })
        .suppressed
    ).toBe(true);
    expect(
      evaluateStaleSuppression('PAYMENT_VERIFIED_CONFIRMED', { status: 'PAYMENT_CONFIRMED', paymentState: 'paid' })
        .suppressed
    ).toBe(false);

    expect(
      evaluateStaleSuppression('ORDER_CANCELLED', { status: 'CANCELLED', paymentState: 'failed' }).suppressed
    ).toBe(false);
  });

  it('strips CR/LF header injection and escapes customer inputs in HTML templates', () => {
    const clean = sanitizeEmailHeader('Hello\r\nBcc: evil@attacker.com\x00World');
    expect(clean).not.toContain('\r');
    expect(clean).not.toContain('\n');
    expect(clean).not.toContain('\x00');

    const rendered = renderNotificationTemplates({
      eventType: 'ORDER_CREATED_UPI_PENDING',
      orderNumber: 'NAV-SEC12345',
      totalPaise: 349900,
      customerName: 'Priya\r\n<script>alert(1)</script>',
      items: [{ title: 'Chuda Set (Size 2.10)', quantity: 1, totalPaise: 349900 }],
      storefrontOrigin: 'https://navacreations.in',
      reason: 'Line1\r\nLine2',
    });
    expect(rendered.emailSubject).not.toMatch(/[\r\n]/);
    expect(rendered.emailHtml).not.toContain('<script>');
    expect(rendered.emailHtml).toContain('&lt;script&gt;');
    expect(rendered.emailHtml).toContain('2.10');
    expect(rendered.emailText).toContain('NAV-SEC12345');
    expect(rendered.emailHtml).not.toMatch(/<img[^>]+width=["']?1["']?/i);
  });

  it('suggests common email domain typo corrections without blocking valid domains', () => {
    expect(suggestEmailTypoCorrection('test@gmial.com')).toBe('test@gmail.com');
    expect(suggestEmailTypoCorrection('buyer@yaho.com')).toBe('buyer@yahoo.com');
    expect(suggestEmailTypoCorrection('bride@outlok.com')).toBe('bride@outlook.com');
    expect(suggestEmailTypoCorrection('valid@gmail.com')).toBeNull();
    expect(suggestEmailTypoCorrection('custom@myatelier.in')).toBeNull();
    expect(suggestEmailTypoCorrection('not-an-email')).toBeNull();
  });
});
