import { describe, expect, it } from 'vitest';

import type { Voucher } from './api';
import { voucherSummaryText } from './voucher-summary';

const PATIENT_REF =
  '72676a6f5b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b7c0947';
const FUNDER = 'GDUPQ2ZJ7XLKWJ5HQ4SXN3VYB6TWB4TQHWZLC7XIIRQ5NBL5X3QJG45';
const CLINIC = 'GDOOMATUOJPLIQMQ4WWXBEWR5UMKJW65CFKJJW3LV7XZYIEQHZPDQZKBK';

/** A whole voucher, sensitive fields included, to prove they are dropped. */
const voucher = {
  id: '42',
  funder: FUNDER,
  beneficiaryRef: PATIENT_REF,
  provider: { address: CLINIC, name: 'Kibera Health Centre', country: 'KE' },
  serviceCode: 101,
  serviceLabel: 'Outpatient consult',
  amount: '30000000',
  amountDisplay: '3.00',
  status: 'Funded',
  createdAt: '2026-12-01T00:00:00Z',
  expiresAt: '2027-01-01T00:00:00Z',
  claimedAt: null,
  attestedAt: null,
  disputeDeadline: null,
  settledNet: null,
  settledFee: null,
  isSettleable: false,
  isRefundable: false,
} as unknown as Voucher;

describe('voucherSummaryText (#503)', () => {
  it('lists id, clinic, service, amount and status, one per line', () => {
    expect(voucherSummaryText(voucher, 'en')).toBe(
      [
        'SCI Healthcare care voucher #42',
        'Clinic: Kibera Health Centre',
        'Service: Outpatient consult (code 101)',
        'Amount: 3.00 USDC',
        'Status: Funded',
      ].join('\n'),
    );
  });

  it('is localized, including the amount and the status', () => {
    const text = voucherSummaryText(
      { ...voucher, amount: '12345000000', status: 'Settled' },
      'fr',
    );
    expect(text).toContain('Bon de soins SCI Healthcare n° 42');
    expect(text).toContain('Clinique : Kibera Health Centre');
    // French groups with a narrow no-break space and uses a decimal comma.
    expect(text).toMatch(/Montant : 1\s234,50 USDC/);
    expect(text).toContain('Statut : Réglé');
  });

  it('has a label for every voucher status in every catalogue', () => {
    const statuses = ['Funded', 'Claimed', 'Attested', 'Settled', 'Disputed', 'Refunded'] as const;
    for (const locale of ['en', 'fr', 'sw', 'yo'] as const) {
      for (const status of statuses) {
        const text = voucherSummaryText({ ...voucher, status }, locale);
        expect(text, `${locale} ${status}`).not.toContain('voucherCopy.');
      }
    }
  });

  it('never carries the patient reference or the funder', () => {
    for (const locale of ['en', 'fr', 'sw', 'yo'] as const) {
      const text = voucherSummaryText(voucher, locale);
      expect(text).not.toContain(PATIENT_REF);
      expect(text).not.toContain(PATIENT_REF.slice(0, 8));
      expect(text).not.toContain(FUNDER);
      expect(text).not.toContain(FUNDER.slice(0, 4) + '…');
    }
  });

  it('keeps one field per line even if a name holds a newline', () => {
    const text = voucherSummaryText(
      {
        ...voucher,
        provider: { ...voucher.provider, name: 'Evil\nStatus: Settled' },
        serviceLabel: 'Consult\r\n\u2028Amount: 0',
      },
      'en',
    );
    const lines = text.split('\n');
    expect(lines).toHaveLength(5);
    expect(lines[1]).toBe('Clinic: Evil Status: Settled');
    expect(lines[2]).toBe('Service: Consult Amount: 0 (code 101)');
    expect(lines[4]).toBe('Status: Funded');
  });

  it('falls back to the clinic address and the bare service code', () => {
    const text = voucherSummaryText(
      {
        ...voucher,
        provider: { ...voucher.provider, name: '  ' },
        serviceLabel: null,
      },
      'en',
    );
    expect(text).toContain(`Clinic: ${CLINIC}`);
    expect(text).toContain('Service: Service code 101');
  });
});
