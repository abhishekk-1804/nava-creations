import { describe, it, expect } from 'vitest';
import {
  parseTelegramChatIds,
  maskTelegramChatId,
  escapeTelegramHtml,
  stripPiiForOwnerAlert,
  redactTelegramSecrets,
  classifyOwnerAlertTier,
  shouldSendExternalOwnerAlert,
  buildSafeAdminDeepLink,
  formatOwnerTelegramMessage,
  formatOwnerAlertEmail,
} from '../src/index.js';

describe('V5 Part C — Zero-PII Owner Telegram & Email Alert Rules', () => {
  it('parses comma/whitespace-separated chat IDs, ignores placeholders/invalid values, and masks IDs', () => {
    expect(parseTelegramChatIds('123456789, -1009876543210; 123456789 placeholder bad_id')).toEqual([
      '123456789',
      '-1009876543210',
    ]);
    expect(parseTelegramChatIds('')).toEqual([]);
    expect(maskTelegramChatId('123456789')).toBe('••••6789');
    expect(maskTelegramChatId('-1009876543210')).toBe('-••••3210');
  });

  it('escapes HTML and strips phones, raw UTRs, emails, tokens, and wa.me links', () => {
    expect(escapeTelegramHtml('A & B <script>alert(1)</script>')).toBe(
      'A &amp; B &lt;script&gt;alert(1)&lt;/script&gt;'
    );
    const stripped = stripPiiForOwnerAlert(
      'Call +91 9845012345 or UTR 432198765432 email buyer@example.in https://wa.me/919845012345?text=hi ?token=secret123'
    );
    expect(stripped).not.toContain('9845012345');
    expect(stripped).not.toContain('432198765432');
    expect(stripped).not.toContain('buyer@example.in');
    expect(stripped).not.toContain('wa.me');
    expect(stripped).not.toContain('secret123');
  });

  it('formats zero-PII action-first Telegram messages with INR grouping and safe admin deep links', () => {
    const formatted = formatOwnerTelegramMessage({
      event: 'DUPLICATE_RRN_COLLISION',
      actionLabel: 'UTR Submitted',
      orderNumber: 'NAV-ABC12345',
      amountPaise: 12345600,
      city: 'Bengaluru',
      exceptionFlag: 'DUPLICATE_RRN_COLLISION',
      detailLine: 'Review payment for 9845099999 <UTR 556677889900> via https://wa.me/919845099999',
      adminPath: '/admin/payments',
      storefrontOrigin: 'https://navacreations.in',
    });

    expect(formatted.tier).toBe('URGENT');
    expect(formatted.html).toContain('[URGENT]');
    expect(formatted.html).toContain('UTR Submitted');
    expect(formatted.html).toContain('₹1,23,456');
    expect(formatted.html).toContain('NAV-ABC12345');
    expect(formatted.html).toContain('Bengaluru');
    expect(formatted.html).toContain('DUPLICATE_RRN_COLLISION');
    expect(formatted.html).toContain('https://navacreations.in/admin/payments');
    expect(formatted.html).not.toContain('9845099999');
    expect(formatted.html).not.toContain('556677889900');
    expect(formatted.html).not.toContain('wa.me');
    expect(formatted.html).not.toContain('<UTR');

    const email = formatOwnerAlertEmail({
      event: 'UTR_SUBMITTED',
      actionLabel: 'UTR Submitted',
      orderNumber: 'NAV-XYZ98765',
      amountPaise: 319900,
      city: 'Mysuru',
      adminPath: '/admin/orders/ord-123',
      storefrontOrigin: 'https://navacreations.in',
    });
    expect(email.subject).toContain('₹3,199');
    expect(email.subject).toContain('NAV-XYZ98765');
    expect(email.text).toContain('https://navacreations.in/admin/orders/ord-123');
    expect(email.text).not.toContain('wa.me');
  });

  it('rejects non-admin and unsafe redirect paths in deep links', () => {
    expect(buildSafeAdminDeepLink('https://navacreations.in', 'https://evil.com/phish').path).toBe('/admin');
    expect(buildSafeAdminDeepLink('https://navacreations.in', '//evil.com/admin').path).toBe('/admin');
    expect(buildSafeAdminDeepLink('https://navacreations.in', '/admin\\evil').path).toBe('/admin');
    expect(buildSafeAdminDeepLink('https://navacreations.in', '/orders/NAV-123').path).toBe('/admin');
    expect(buildSafeAdminDeepLink('https://navacreations.in', '/admin/orders/abc').url).toBe(
      'https://navacreations.in/admin/orders/abc'
    );
  });

  it('routes Urgent bypassing quiet hours, Normal respecting quiet hours, and Info to Admin Bell only', () => {
    expect(classifyOwnerAlertTier('UTR_SUBMITTED')).toBe('URGENT');
    expect(classifyOwnerAlertTier('DUPLICATE_RRN_COLLISION')).toBe('URGENT');
    expect(classifyOwnerAlertTier('LATE_PAYMENT_UTR')).toBe('URGENT');
    expect(classifyOwnerAlertTier('CANCELLATION_REQUESTED')).toBe('URGENT');
    expect(classifyOwnerAlertTier('HIGH_VALUE_ORDER')).toBe('URGENT');
    expect(classifyOwnerAlertTier('NEW_ORDER')).toBe('NORMAL');
    expect(classifyOwnerAlertTier('NEW_ENQUIRY')).toBe('NORMAL');
    expect(classifyOwnerAlertTier('ORDER_CANCELLED')).toBe('NORMAL');
    expect(classifyOwnerAlertTier('LOW_STOCK')).toBe('INFO');
    expect(classifyOwnerAlertTier('NEW_REVIEW')).toBe('INFO');

    expect(shouldSendExternalOwnerAlert({ tier: 'URGENT', withinQuietHours: true })).toBe(true);
    expect(shouldSendExternalOwnerAlert({ tier: 'URGENT', withinQuietHours: false })).toBe(true);
    expect(shouldSendExternalOwnerAlert({ tier: 'NORMAL', withinQuietHours: true })).toBe(false);
    expect(shouldSendExternalOwnerAlert({ tier: 'NORMAL', withinQuietHours: false })).toBe(true);
    expect(shouldSendExternalOwnerAlert({ tier: 'INFO', withinQuietHours: false })).toBe(false);
    expect(shouldSendExternalOwnerAlert({ tier: 'INFO', withinQuietHours: true })).toBe(false);
  });

  it('redacts Telegram API URLs, bot<TOKEN>, exact configured token, and nested Error.cause', () => {
    const fakeToken = '123456789:TEST_SECRET_TOKEN_XYZ_9876';
    const causeErr = new Error(`connect failed to https://api.telegram.org/bot${fakeToken}/sendMessage`);
    const topErr = new Error(`fetch failed for bot${fakeToken}`, { cause: causeErr });
    const redacted = redactTelegramSecrets(topErr, fakeToken);
    expect(redacted).not.toContain(fakeToken);
    expect(redacted).not.toContain('api.telegram.org/bot');
    expect(redacted).not.toContain('TEST_SECRET_TOKEN_XYZ_9876');
    expect(redacted).toContain('[telegram-url-redacted]');
  });
});
