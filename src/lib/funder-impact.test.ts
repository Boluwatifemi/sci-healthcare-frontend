// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from 'vitest';

import {
  cacheFunderImpact,
  readCachedFunderImpact,
  summariseFunderImpact,
} from './funder-impact';
import { STORAGE_KEYS } from './storage';

const FUNDER = 'GCFIRY65OQE7DFP5KLNS2PF2LVZMUZYJX4OZIEQ36N2IQANUB5XVYOJR';
const NOW = '2026-12-20T09:00:00.000Z';

beforeEach(() => window.localStorage.clear());

describe('summariseFunderImpact', () => {
  it('counts completed care and separates settled from refunded value', () => {
    const summary = summariseFunderImpact(
      [
        { status: 'Funded', amount: '10000000' },
        { status: 'Settled', amount: '20000000' },
        { status: 'Refunded', amount: '30000000' },
        {
          status: 'Disputed',
          disputeOutcome: 'Refunded',
          amount: '40000000',
        },
        { status: 'Disputed', amount: '50000000' },
      ],
      NOW,
    );

    expect(summary).toEqual({
      voucherCount: 5,
      careDelivered: 1,
      settledAmount: '20000000',
      refundedAmount: '70000000',
      updatedAt: NOW,
    });
  });
});

describe('funder impact cache', () => {
  it('persists and scopes the summary to its funder address', () => {
    const summary = summariseFunderImpact(
      [{ status: 'Settled', amount: '10000000' }],
      NOW,
    );

    expect(cacheFunderImpact(FUNDER, summary)).toBe(true);
    expect(readCachedFunderImpact(FUNDER)).toEqual(summary);
    expect(readCachedFunderImpact('GOTHER')).toBeNull();
    expect(
      JSON.parse(
        window.localStorage.getItem(STORAGE_KEYS.FUNDER_IMPACT) ?? 'null',
      ),
    ).toMatchObject({ address: FUNDER, impact: summary });
  });

  it('ignores malformed cached data', () => {
    window.localStorage.setItem(STORAGE_KEYS.FUNDER_IMPACT, '{broken');
    expect(readCachedFunderImpact(FUNDER)).toBeNull();
  });
});
