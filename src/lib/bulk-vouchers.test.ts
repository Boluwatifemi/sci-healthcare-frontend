import { describe, expect, it } from 'vitest';

import {
  BULK_VOUCHER_HEADERS,
  MAX_BULK_VOUCHERS,
  parseBulkVoucherCsv,
  validateBulkVoucherDraft,
  type BulkVoucherDraft,
} from './bulk-vouchers';

const draft: BulkVoucherDraft = {
  beneficiaryRef: 'a'.repeat(64),
  provider: 'GCLINIC',
  serviceCode: '3',
  amount: '1.25',
  expiresAt: '2026-12-24',
};

const providers = [
  {
    address: 'GCLINIC',
    services: [
      {
        code: 3,
        label: 'Consultation',
        price: '5000000',
        priceDisplay: '0.50',
        active: true,
      },
    ],
  },
];

describe('bulk voucher CSV input', () => {
  it('parses quoted CSV, reordered headers, and blank lines', () => {
    const input = [
      '\uFEFFprovider,serviceCode,beneficiaryRef,expiresAt,amount',
      `"GCLINIC",3,${'a'.repeat(64)},2026-12-24,1.25`,
      '',
    ].join('\r\n');

    expect(parseBulkVoucherCsv(input)).toEqual([draft]);
  });

  it('requires the exact safe schema and limits row count', () => {
    expect(() => parseBulkVoucherCsv('name,amount')).toThrow(
      'header must contain',
    );
    expect(() =>
      parseBulkVoucherCsv(
        [
          BULK_VOUCHER_HEADERS.join(','),
          ...Array.from({ length: MAX_BULK_VOUCHERS + 1 }, () =>
            [
              draft.beneficiaryRef,
              draft.provider,
              '3',
              '1.25',
              draft.expiresAt,
            ].join(','),
          ),
        ].join('\n'),
      ),
    ).toThrow('at most 50');
  });

  it('rejects malformed quoting and rows with the wrong number of columns', () => {
    expect(() =>
      parseBulkVoucherCsv(`${BULK_VOUCHER_HEADERS.join(',')}\n"unfinished`),
    ).toThrow('unterminated quoted field');
    expect(() =>
      parseBulkVoucherCsv(
        `${BULK_VOUCHER_HEADERS.join(',')}\n${draft.beneficiaryRef},GCLINIC,3`,
      ),
    ).toThrow('must contain 5 fields');
  });
});

describe('bulk voucher draft validation', () => {
  it('accepts a valid opaque reference for an active clinic service', () => {
    expect(
      validateBulkVoucherDraft(
        draft,
        providers,
        Date.parse('2026-12-22T00:00:00Z'),
      ),
    ).toBeNull();
  });

  it('rejects invalid references, inactive services, underpriced amounts, and past expiry', () => {
    const now = Date.parse('2026-12-22T00:00:00Z');
    expect(
      validateBulkVoucherDraft(
        { ...draft, beneficiaryRef: 'patient name' },
        providers,
        now,
      ),
    ).toContain('64 hexadecimal');
    expect(
      validateBulkVoucherDraft({ ...draft, serviceCode: '9' }, providers, now),
    ).toContain('active service');
    expect(
      validateBulkVoucherDraft({ ...draft, amount: '0.25' }, providers, now),
    ).toContain('listed price');
    expect(
      validateBulkVoucherDraft(
        { ...draft, expiresAt: '2026-12-20' },
        providers,
        now,
      ),
    ).toContain('future');
  });
});
