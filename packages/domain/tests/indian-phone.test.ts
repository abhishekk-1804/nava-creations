import { describe, it, expect } from 'vitest';
import { normalizeIndianPhoneStrict } from '../src/index.js';

describe('Pre-RC2 — Strict Shared Indian Phone Normalizer', () => {
  it('keeps valid 10-digit numbers untouched, including numbers starting with 91', () => {
    expect(normalizeIndianPhoneStrict('9111111111')).toEqual({
      ok: true,
      value: '9111111111',
      country: 'IN',
    });
    expect(normalizeIndianPhoneStrict('9811059971')).toEqual({
      ok: true,
      value: '9811059971',
      country: 'IN',
    });
    expect(normalizeIndianPhoneStrict('(98110) 599-71')).toEqual({
      ok: true,
      value: '9811059971',
      country: 'IN',
    });
  });

  it('strips +91 / 91 only for 12 digits and single leading 0 only for 11 digits', () => {
    expect(normalizeIndianPhoneStrict('+919811059971')).toEqual({
      ok: true,
      value: '9811059971',
      country: 'IN',
    });
    expect(normalizeIndianPhoneStrict('+91 98110-59971')).toEqual({
      ok: true,
      value: '9811059971',
      country: 'IN',
    });
    expect(normalizeIndianPhoneStrict('919811059971')).toEqual({
      ok: true,
      value: '9811059971',
      country: 'IN',
    });
    expect(normalizeIndianPhoneStrict('09811059971')).toEqual({
      ok: true,
      value: '9811059971',
      country: 'IN',
    });
  });

  it('rejects doubled numbers, invalid prefixes, short/long digits, and non-numeric input', () => {
    expect(normalizeIndianPhoneStrict('98110599719811059971').ok).toBe(false);
    expect(normalizeIndianPhoneStrict('5123456789').ok).toBe(false);
    expect(normalizeIndianPhoneStrict('009811059971').ok).toBe(false);
    expect(normalizeIndianPhoneStrict('+9811059971').ok).toBe(false);
    expect(normalizeIndianPhoneStrict('919111111').ok).toBe(false);
    expect(normalizeIndianPhoneStrict('98abc59971').ok).toBe(false);
    expect(normalizeIndianPhoneStrict('').ok).toBe(false);
  });
});
