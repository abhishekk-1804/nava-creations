import { describe, it, expect } from 'vitest';
import {
  buildUpiPaymentUri,
  buildUpiAppIntentUrls,
  encodeRfc3986Component,
  normalizeUpiReferenceNote,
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
    expect(result.orderReferenceTag).toBe('NAV-ABC123456');
    expect(result.upiUri.startsWith('upi://pay?')).toBe(true);

    const parsed = new URLSearchParams(result.queryString);
    expect(parsed.get('pa')).toBe('studio.nava@okicici');
    expect(parsed.get('pn')).toBe('NAVA Creations & Studio');
    expect(parsed.get('am')).toBe('3499.50');
    expect(parsed.get('cu')).toBe('INR');
    expect(parsed.get('tn')).toBe('NAV-ABC123456');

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
    const explicitLinks = buildUpiAppIntentUrls(result.queryString);
    expect(result.appDeepLinks).toEqual(explicitLinks);
    expect(result.appDeepLinks.genericUpi).toBe(result.upiUri);
    expect(result.appDeepLinks.gpay).toBe(`tez://upi/pay?${result.queryString}`);
    expect(result.appDeepLinks.phonepe).toBe(`phonepe://pay?${result.queryString}`);
    expect(result.appDeepLinks.paytm).toBe(`paytmmp://pay?${result.queryString}`);
    expect(result.appDeepLinks.bhim).toBe(result.upiUri);
    for (const uri of Object.values(result.appDeepLinks)) {
      expect(uri).not.toContain('+');
      expect(uri).toContain('%20');
      expect(uri).toContain('tn=NAV-ABC123456');
      expect(uri).not.toContain('mc=');
      expect(uri).not.toContain('orgid=');
      expect(uri).not.toContain('sign=');
    }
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

  it('uses RFC 3986 %20 encoding without +, never double-prefix NAVA-NAV-, and sanitizes parameter injection', () => {
    expect(encodeRfc3986Component("NAVA Studio! (Bengaluru)")).toBe('NAVA%20Studio%21%20%28Bengaluru%29');
    expect(encodeRfc3986Component('NAVA Studio')).not.toContain('+');

    expect(normalizeUpiReferenceNote('NAV-ABC123456')).toBe('NAV-ABC123456');
    expect(normalizeUpiReferenceNote('NAVA-NAV-ABC123456')).toBe('NAV-ABC123456');
    expect(normalizeUpiReferenceNote('NAV-1', 'NAVA-NAV-XYZ99')).toBe('NAV-XYZ99');
    expect(normalizeUpiReferenceNote('ORD-2026-BLR-88')).toBe('NAV-ORD-2026-BLR-88');

    const injected = buildUpiPaymentUri({
      upiVpa: 'studio@okaxis',
      merchantName: "NAVA Studio\r\nJewels=Fake?pa=bad@upi#frag!",
      amountPaise: 250000,
      orderNumber: 'NAV-99887766',
      note: 'NAV-99887766&am=1.00=hack?#\n',
    });

    expect(injected.queryString).not.toContain('+');
    expect(injected.queryString).not.toContain('%2520');
    expect(injected.queryString).toContain('%20');
    expect(injected.queryString).toContain('NAVA%20StudioJewelsFake');
    const parsed = new URLSearchParams(injected.queryString);
    expect(parsed.get('am')).toBe('2500.00');
    expect(parsed.get('pa')).toBe('studio@okaxis');
    expect(parsed.get('tn')).toBe('NAV-99887766am1.00hack');
    expect(parsed.get('tn')).not.toContain('NAVA-NAV-');
  });
});
