import { describe, expect, it } from 'vitest';
import {
  extractVoucherId,
  parseManualEntry,
} from '@/components/QrScannerModal';

describe('extractVoucherId', () => {
  it('extracts plain number or alphanumeric id', () => {
    expect(extractVoucherId('42')).toBe('42');
    expect(extractVoucherId('#42')).toBe('42');
    expect(extractVoucherId('vch-abc-123')).toBe('vch-abc-123');
  });

  it('extracts voucher id from full URL', () => {
    expect(extractVoucherId('https://sci-healthcare.org/vouchers/42')).toBe(
      '42',
    );
    expect(
      extractVoucherId('http://localhost:3000/vouchers/105?contract=C123'),
    ).toBe('105');
    expect(extractVoucherId('/vouchers/999')).toBe('999');
  });

  it('extracts voucher id from JSON payload', () => {
    expect(extractVoucherId('{"id":"42","contract":"C123"}')).toBe('42');
    expect(extractVoucherId('{"voucherId":"88"}')).toBe('88');
    expect(extractVoucherId('{"id":"#55"}')).toBe('55');
  });

  it('returns null for empty or invalid input', () => {
    expect(extractVoucherId('')).toBeNull();
    expect(extractVoucherId('   ')).toBeNull();
    expect(extractVoucherId('invalid input with spaces')).toBeNull();
  });
});

describe('parseManualEntry (#490)', () => {
  const code = '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d';

  it('accepts a voucher number alone', () => {
    expect(parseManualEntry('42')).toEqual({ ok: true, voucherId: '42' });
    expect(parseManualEntry('#42', '   ')).toEqual({
      ok: true,
      voucherId: '42',
    });
  });

  it('accepts a voucher number with a typed presence code', () => {
    expect(parseManualEntry('42', code.toUpperCase())).toEqual({
      ok: true,
      voucherId: '42',
      presenceSecret: code,
    });
  });

  it('reads the code from a pasted patient pass payload', () => {
    expect(parseManualEntry(`sci-healthcare:presence:42:${code}`)).toEqual({
      ok: true,
      voucherId: '42',
      presenceSecret: code,
    });
  });

  it('reports which field is wrong', () => {
    expect(parseManualEntry('not a voucher', code)).toEqual({
      ok: false,
      error: 'voucher',
    });
    expect(parseManualEntry('42', 'abc')).toEqual({
      ok: false,
      error: 'presenceCode',
    });
  });
});
