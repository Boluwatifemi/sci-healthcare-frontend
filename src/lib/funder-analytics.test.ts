import { describe, expect, it } from 'vitest';

import type { Voucher } from './api';
import { summarizeFunderAnalytics } from './funder-analytics';

function voucher(
  id: string,
  overrides: Partial<Voucher> = {},
): Voucher {
  return {
    id,
    funder: 'GFUNDER',
    beneficiaryRef: 'ab'.repeat(32),
    provider: {
      address: 'GPROVIDER',
      name: 'Ikeja General Clinic',
      country: 'NG',
    },
    serviceCode: 101,
    serviceLabel: 'Outpatient consult',
    amount: '30000000',
    amountDisplay: '3.00',
    status: 'Funded',
    createdAt: '2026-05-02T10:00:00.000Z',
    expiresAt: '2026-06-01T10:00:00.000Z',
    claimedAt: null,
    attestedAt: null,
    disputeDeadline: null,
    settledNet: null,
    settledFee: null,
    disputeReason: null,
    refundableAt: null,
    isSettleable: false,
    isRefundable: false,
    ...overrides,
  };
}

describe('summarizeFunderAnalytics', () => {
  it('aggregates recent funding, settlements and provider countries', () => {
    const now = Date.parse('2026-05-31T12:00:00.000Z');
    const summary = summarizeFunderAnalytics(
      [
        voucher('1', { status: 'Settled' }),
        voucher('2', {
          createdAt: '2026-05-12T12:00:00.000Z',
          amount: '50000000',
          provider: {
            address: 'GOTHER',
            name: 'Nairobi Care',
            country: 'KE',
          },
        }),
        voucher('old', { createdAt: '2025-01-01T00:00:00.000Z' }),
      ],
      30,
      now,
    );

    expect(summary.fundedCount).toBe(2);
    expect(summary.settledCount).toBe(1);
    expect(summary.redemptionRate).toBe(50);
    expect(summary.totalAmount).toBe(80_000_000n);
    expect(summary.countries).toEqual([
      { country: 'KE', count: 1, amount: 50_000_000n },
      { country: 'NG', count: 1, amount: 30_000_000n },
    ]);
    expect(summary.trend).toHaveLength(2);
  });

  it('returns zero metrics when there is no funding in the selected period', () => {
    const summary = summarizeFunderAnalytics([], 90, Date.now());
    expect(summary).toMatchObject({
      fundedCount: 0,
      settledCount: 0,
      redemptionRate: 0,
      totalAmount: 0n,
      trend: [],
      countries: [],
    });
  });
});
