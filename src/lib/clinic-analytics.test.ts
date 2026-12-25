import { describe, expect, it } from 'vitest';

import type { Receipt, Voucher } from './api';
import {
  buildFlowSeries,
  buildPeakHours,
  computeClinicAnalytics,
  formatMinutes,
  peakHourOf,
} from './clinic-analytics';

const PROVIDER = 'GCATS5YOVB6ROX2WUNKGNQ2MP3GMXDMKSG2O4N5CLX3A6W4PZGZZI55U';

function voucher(overrides: Partial<Voucher> & { id: string }): Voucher {
  return {
    funder: 'GCFIRY65OQE7DFP5KLNS2PF2LVZMUZYJX4OZIEQ36N2IQANUB5XVYOJR',
    beneficiaryRef: 'ab'.repeat(32),
    provider: { address: PROVIDER, name: 'Clinic', country: 'NG' },
    serviceCode: 101,
    serviceLabel: 'Consult',
    amount: '30000000',
    amountDisplay: '3.00',
    status: 'Funded',
    createdAt: '2026-06-01T09:00:00.000Z',
    expiresAt: '2026-07-01T09:00:00.000Z',
    claimedAt: null,
    attestedAt: null,
    disputeDeadline: null,
    settledNet: null,
    settledFee: null,
    isSettleable: false,
    isRefundable: false,
    ...overrides,
  };
}

function receipt(overrides: Partial<Receipt> & { voucherId: string }): Receipt {
  return {
    providerAddress: PROVIDER,
    serviceCode: 101,
    amount: '30000000',
    amountDisplay: '3.00',
    settledAt: '2026-06-01T11:00:00.000Z',
    ...overrides,
  };
}

describe('clinic analytics', () => {
  it('builds a daily flow series for the requested window', () => {
    const vouchers = [
      voucher({
        id: '1',
        createdAt: '2026-06-02T08:00:00.000Z',
        claimedAt: '2026-06-02T10:00:00.000Z',
        attestedAt: '2026-06-02T10:30:00.000Z',
      }),
      voucher({ id: '2', createdAt: '2026-06-01T08:00:00.000Z' }),
    ];
    const receipts = [receipt({ voucherId: '1', settledAt: '2026-06-02T12:00:00.000Z' })];
    const flow = buildFlowSeries(
      vouchers,
      receipts,
      new Date('2026-06-02T20:00:00.000Z'),
      3,
    );
    expect(flow.map((point) => point.date)).toEqual(['2026-05-31', '2026-06-01', '2026-06-02']);
    expect(flow[2]).toEqual({ date: '2026-06-02', funded: 1, claimed: 1, settled: 1 });
    expect(flow[1]).toEqual({ date: '2026-06-01', funded: 1, claimed: 0, settled: 0 });
  });

  it('counts patient arrivals by UTC hour and finds the peak', () => {
    const vouchers = [
      voucher({ id: '1', claimedAt: '2026-06-01T09:15:00.000Z' }),
      voucher({ id: '2', claimedAt: '2026-06-01T09:45:00.000Z' }),
      voucher({ id: '3', claimedAt: '2026-06-02T14:00:00.000Z' }),
      voucher({ id: '4' }),
    ];
    const buckets = buildPeakHours(vouchers);
    expect(buckets).toHaveLength(24);
    expect(buckets[9]?.count).toBe(2);
    expect(buckets[14]?.count).toBe(1);
    expect(peakHourOf(buckets)).toBe(9);
    expect(peakHourOf(buildPeakHours([]))).toBeNull();
  });

  it('computes average service time and identifies the slowest stage', () => {
    const vouchers = [
      voucher({
        id: '1',
        createdAt: '2026-06-01T08:00:00.000Z',
        claimedAt: '2026-06-01T08:30:00.000Z',
        attestedAt: '2026-06-01T09:30:00.000Z',
      }),
      voucher({
        id: '2',
        createdAt: '2026-06-01T10:00:00.000Z',
        claimedAt: '2026-06-01T10:10:00.000Z',
        attestedAt: '2026-06-01T11:10:00.000Z',
      }),
    ];
    const receipts = [
      receipt({ voucherId: '1', settledAt: '2026-06-01T12:30:00.000Z' }),
      receipt({ voucherId: '2', settledAt: '2026-06-01T14:10:00.000Z' }),
    ];
    const analytics = computeClinicAnalytics(
      vouchers,
      receipts,
      new Date('2026-06-03T00:00:00.000Z'),
    );
    expect(analytics.averageServiceMinutes).toBe(60);
    expect(analytics.stages.fundedToClaimed).toBe(20);
    expect(analytics.stages.attestedToSettled).toBe(180);
    expect(analytics.bottleneck?.stage).toBe('attestedToSettled');
    expect(analytics.bottleneck?.share).toBeGreaterThan(0.5);
    expect(analytics.totalVouchers).toBe(2);
  });

  it('flags stalled vouchers and handles empty data', () => {
    const analytics = computeClinicAnalytics(
      [voucher({ id: '1', claimedAt: '2026-06-01T00:00:00.000Z' })],
      [],
      new Date('2026-06-03T00:00:00.000Z'),
    );
    expect(analytics.stalledCount).toBe(1);

    const empty = computeClinicAnalytics([], [], new Date('2026-06-03T00:00:00.000Z'));
    expect(empty.averageServiceMinutes).toBeNull();
    expect(empty.bottleneck).toBeNull();
    expect(empty.peakHour).toBeNull();
  });

  it('formats minute durations', () => {
    expect(formatMinutes(null)).toBe('—');
    expect(formatMinutes(0.5)).toBe('<1m');
    expect(formatMinutes(45)).toBe('45m');
    expect(formatMinutes(120)).toBe('2h');
    expect(formatMinutes(135)).toBe('2h 15m');
  });
});
