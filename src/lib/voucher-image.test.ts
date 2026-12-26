import { describe, expect, it } from 'vitest';

import { translate } from '@/i18n/translate';

import {
  voucherImageContent,
  wrapText,
  type VoucherImageInput,
} from './voucher-image';

const INPUT: VoucherImageInput = {
  voucherId: '42',
  contract: 'CCONTRACT',
  service: 'Outpatient consult',
  clinic: 'Ikeja General Clinic',
  expires: '30 Dec 2026',
};

const en = (key: string, params?: Record<string, string | number>) =>
  translate('en', key, params);

describe('voucherImageContent (#507)', () => {
  it('carries the voucher number, service, clinic, expiry and a public link', () => {
    expect(voucherImageContent(INPUT, 'https://app.test', en)).toEqual({
      brand: 'SCI Healthcare',
      title: 'Voucher #42',
      rows: [
        { label: 'Service', value: 'Outpatient consult' },
        { label: 'Clinic', value: 'Ikeja General Clinic' },
        { label: 'Expires', value: '30 Dec 2026' },
      ],
      scanHint: 'Scan at the clinic to open this voucher',
      qrText: 'https://app.test/vouchers/42?contract=CCONTRACT',
    });
  });

  it('drops everything else, even when a whole voucher is passed in', () => {
    const secrets = {
      beneficiaryRef: 'b'.repeat(64),
      funder: `G${'F'.repeat(55)}`,
      amount: '987654321',
      presenceSecret: 'deadbeef',
    };
    const output = JSON.stringify(
      voucherImageContent(
        { ...INPUT, ...secrets } as VoucherImageInput,
        'https://app.test',
        en,
      ),
    );
    for (const secret of Object.values(secrets)) {
      expect(output).not.toContain(secret);
    }
  });

  it('is written in the reader’s language', () => {
    const content = voucherImageContent(
      INPUT,
      'https://app.test',
      (key, params) => translate('fr', key, params),
    );
    expect(content.title).toBe('Bon #42');
    expect(content.rows.map((row) => row.label)).toContain('Clinique');
    expect(content.scanHint).toContain('clinique');
  });

  it('refuses anything that is not a voucher id', () => {
    for (const voucherId of ['', '0', '1/../my', '4 2']) {
      expect(() =>
        voucherImageContent({ ...INPUT, voucherId }, 'https://app.test', en),
      ).toThrow('Not a voucher id');
    }
  });
});

describe('wrapText', () => {
  // One unit per character keeps the widths readable.
  const measure = (text: string) => [...text].length;

  it('keeps short text on one line', () => {
    expect(wrapText('Ikeja Clinic', 20, 2, measure)).toEqual(['Ikeja Clinic']);
  });

  it('breaks between words', () => {
    expect(wrapText('Ikeja General Clinic', 13, 2, measure)).toEqual([
      'Ikeja General',
      'Clinic',
    ]);
  });

  it('ends the last line with an ellipsis when the text does not fit', () => {
    const lines = wrapText('one two three four five six', 8, 2, measure);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/…$/);
    for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(8);
  });

  it('cuts a single word wider than the line', () => {
    expect(wrapText('Supercalifragilistic', 6, 2, measure)).toEqual(['Super…']);
  });
});
