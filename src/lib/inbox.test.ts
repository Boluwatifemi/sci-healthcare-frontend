import { describe, expect, it } from 'vitest';

import type { Voucher } from './api';
import { buildInbox, EXPIRING_SOON_MS, inboxCount } from './inbox';

const ME = 'G' + 'M'.repeat(55);
const CLINIC = 'G' + 'C'.repeat(55);
const NOW = Date.UTC(2026, 5, 15, 12);
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

function voucher(id: string, overrides: Partial<Voucher> = {}): Voucher {
  return {
    id,
    funder: ME,
    beneficiaryRef: '00'.repeat(32),
    provider: { address: CLINIC, name: 'Ikeja Clinic', country: 'NG' },
    serviceCode: 1,
    serviceLabel: 'Consult',
    amount: '50000000',
    amountDisplay: '5.00',
    status: 'Funded',
    createdAt: iso(NOW - 48 * HOUR),
    expiresAt: iso(NOW + 30 * 24 * HOUR),
    claimedAt: null,
    attestedAt: null,
    disputeDeadline: null,
    settledNet: null,
    settledFee: null,
    refundableAt: null,
    isSettleable: false,
    isRefundable: false,
    ...overrides,
  };
}

const empty = {
  funded: [],
  received: [],
  claimed: [],
  isAttester: false,
  nowMs: NOW,
};

describe('buildInbox — funder', () => {
  it('lists refunds, open dispute windows and vouchers about to expire', () => {
    const inbox = buildInbox({
      ...empty,
      wallet: ME,
      funded: [
        voucher('1', { isRefundable: true, expiresAt: iso(NOW - HOUR) }),
        voucher('2', {
          status: 'Attested',
          disputeDeadline: iso(NOW + 3 * HOUR),
        }),
        voucher('3', { status: 'Claimed' }),
        voucher('4', { expiresAt: iso(NOW + 2 * 24 * HOUR) }),
        // Not yet close to expiry: nothing to do.
        voucher('5', { expiresAt: iso(NOW + EXPIRING_SOON_MS + HOUR) }),
        // The dispute window has closed: settling is the clinic's move.
        voucher('6', { status: 'Attested', disputeDeadline: iso(NOW - HOUR) }),
        // Someone else's voucher.
        voucher('7', { funder: CLINIC, isRefundable: true }),
      ],
    });
    expect(inbox.funder.map((i) => [i.voucherId, i.kind])).toEqual([
      ['2', 'reviewClaim'],
      ['4', 'expiringSoon'],
      ['3', 'reviewClaim'],
      ['1', 'refund'],
    ]);
    expect(inbox.funder[0]).toMatchObject({
      role: 'funder',
      href: '/vouchers/2',
      dueAt: NOW + 3 * HOUR,
      clinicName: 'Ikeja Clinic',
      key: 'funder:reviewClaim:2',
    });
  });

  it('counts a voucher once even when it is fetched by two queries', () => {
    const v = voucher('1', { isRefundable: true });
    const inbox = buildInbox({ ...empty, wallet: ME, funded: [v, v] });
    expect(inbox.funder).toHaveLength(1);
  });
});

describe('buildInbox — clinic', () => {
  it('lists settleable vouchers and live vouchers to claim', () => {
    const inbox = buildInbox({
      ...empty,
      wallet: CLINIC,
      received: [
        voucher('1', { status: 'Attested', isSettleable: true }),
        voucher('2', { expiresAt: iso(NOW + 5 * HOUR) }),
        voucher('3', { expiresAt: iso(NOW - HOUR) }), // expired: cannot be claimed
        voucher('4', { status: 'Claimed' }), // waiting on an attester
      ],
    });
    expect(inbox.clinic.map((i) => [i.voucherId, i.kind])).toEqual([
      ['2', 'claim'],
      ['1', 'settle'],
    ]);
  });
});

describe('buildInbox — attester', () => {
  const claimed = [
    voucher('1', { status: 'Claimed', refundableAt: iso(NOW + 10 * HOUR) }),
    voucher('2', { status: 'Claimed', refundableAt: iso(NOW + 2 * HOUR) }),
    voucher('3', {
      status: 'Claimed',
      provider: { address: ME, name: 'My clinic', country: 'NG' },
    }),
    voucher('4', { status: 'Attested' }),
  ];

  it('lists other clinics’ claims, most urgent first', () => {
    const inbox = buildInbox({
      ...empty,
      wallet: ME,
      claimed,
      isAttester: true,
    });
    expect(inbox.attester.map((i) => [i.voucherId, i.kind])).toEqual([
      ['2', 'attest'],
      ['1', 'attest'],
    ]);
  });

  it('is empty for a wallet that is not an attester', () => {
    expect(buildInbox({ ...empty, wallet: ME, claimed }).attester).toEqual([]);
  });
});

describe('inboxCount', () => {
  it('adds up every role', () => {
    const inbox = buildInbox({
      ...empty,
      wallet: ME,
      funded: [voucher('1', { isRefundable: true })],
      received: [
        voucher('2', { provider: { address: ME, name: 'Me', country: 'NG' } }),
      ],
      claimed: [voucher('3', { status: 'Claimed' })],
      isAttester: true,
    });
    expect(inboxCount(inbox)).toBe(3);
    expect(inbox.clinic[0]?.kind).toBe('claim');
  });
});
