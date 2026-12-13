import { describe, it, expect } from 'vitest';
import {
  buildUpiPaymentUri,
  normalizeUtrReference,
  isValidNumericRrn,
  buildVerifiedCreditKey,
  isValidUpiVpaSyntax,
} from '../src/payment/upi-uri.js';

describe('Canonical UPI Payment URI Builder & RRN Helpers', () => {
  it('builds a clean STANDARD_VPA URI without fabricated mc, mode, orgid, or tr fields', () => {
    const result = buildUpiPaymentUri({
      upiVpa: 'studio.nava@okicici',
      merchantName: 'NAVA Creations & Studio',
      amountPaise: 349950,
      orderNumber: 'NAV-ABC123456',
      upiMode: 'STANDARD_VPA',
    });

    expect(result.upiMode).toBe('STANDARD_VPA');
    expect(result.amountRupees).toBe('3499.50');
    expect(result.orderReferenceTag).toBe('NAVA-NAV-ABC123456');
    expect(result.upiUri.startsWith('upi://pay?')).toBe(true);

    const parsed = new URLSearchParams(result.queryString);
    expect(parsed.get('pa')).toBe('studio.nava@okicici');
    expect(parsed.get('pn')).toBe('NAVA Creations & Studio');
    expect(parsed.get('am')).toBe('3499.50');
    expect(parsed.get('cu')).toBe('INR');
    expect(parsed.get('tn')).toBe('NAVA-NAV-ABC123456');

    // Never invent merchant parameters in standard mode
    expect(parsed.has('mc')).toBe(false);
    expect(parsed.has('mode')).toBe(false);
    expect(parsed.has('orgid')).toBe(false);
    expect(parsed.has('sign')).toBe(false);
    expect(parsed.has('tr')).toBe(false);

    // Properly percent-encodes spaces and special chars cleanly
    expect(result.queryString).toContain('NAVA%20Creations%20%26%20Studio');
    expect(result.queryString).not.toContain('%40');

    // QR and app deep links share the exact canonical query string
    expect(result.appDeepLinks.genericUpi).toBe(result.upiUri);
    expect(result.appDeepLinks.gpay).toBe(`tez://upi/pay?${result.queryString}`);
    expect(result.appDeepLinks.phonepe).toBe(`phonepe://pay?${result.queryString}`);
    expect(result.appDeepLinks.paytm).toBe(`paytmmp://pay?${result.queryString}`);
  });

  it('builds VERIFIED_MERCHANT URI with configured merchant params and never invents unconfigured fields', () => {
    const result = buildUpiPaymentUri({
      upiVpa: 'nava.merchant@icici',
      merchantName: 'NAVA CREATIONS',
      amountPaise: 189900,
      orderNumber: 'NAV-K8M4P9X2',
      upiMode: 'VERIFIED_MERCHANT',
      merchantCategoryCode: '5944',
      acquirerMode: '02',
    });

    expect(result.upiMode).toBe('VERIFIED_MERCHANT');
    const parsed = new URLSearchParams(result.queryString);
    expect(parsed.get('pa')).toBe('nava.merchant@icici');
    expect(parsed.get('mc')).toBe('5944');
    expect(parsed.get('mode')).toBe('02');
    expect(parsed.get('tr')).toBe('NAV-K8M4P9X2');
    expect(parsed.get('am')).toBe('1899.00');
    expect(parsed.get('cu')).toBe('INR');
    expect(parsed.has('orgid')).toBe(false);
    expect(parsed.has('sign')).toBe(false);
  });

  it('rejects malformed VPA or non-integer / zero amounts', () => {
    expect(isValidUpiVpaSyntax('not-a-vpa')).toBe(false);
    expect(isValidUpiVpaSyntax('studio@okaxis')).toBe(true);
    expect(() =>
      buildUpiPaymentUri({
        upiVpa: 'invalid',
        merchantName: 'NAVA',
        amountPaise: 100,
        orderNumber: 'NAV-1',
      })
    ).toThrow();
    expect(() =>
      buildUpiPaymentUri({
        upiVpa: 'studio@okaxis',
        merchantName: 'NAVA',
        amountPaise: 0,
        orderNumber: 'NAV-1',
      })
    ).toThrow();
  });

  it('normalizes 12-digit numeric RRN references and builds stable verified credit keys', () => {
    expect(normalizeUtrReference(' 431289110099 ')).toBe('431289110099');
    expect(isValidNumericRrn('4312 8911 0099')).toBe(false);
    expect(isValidNumericRrn(' 431289110099 ')).toBe(true);
    expect(isValidNumericRrn('43128911009A')).toBe(false);
    expect(isValidNumericRrn('12345')).toBe(false);
    expect(buildVerifiedCreditKey(' utr-431289110099 ')).toBe('BANKCREDIT:UTR-431289110099');
  });
});
