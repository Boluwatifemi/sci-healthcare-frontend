import { describe, expect, it } from 'vitest';

import type { Provider, Voucher } from './api';
import { recommendVouchers } from './recommendations';

function provider(overrides: Partial<Provider> = {}): Provider {
  return {
    address: 'GCLINIC1',
    name: 'Ikeja General Clinic',
    country: 'NG',
    status: 'Active',
    registeredAt: '2026-01-01T00:00:00.000Z',
    services: [
      {
        code: 101,
        label: 'Outpatient consult',
        price: '30000000',
        priceDisplay: '3.00',
        active: true,
      },
    ],
    ...overrides,
  };
}

function voucher(overrides: Partial<Voucher> = {}): Voucher {
  return {
    id: '1',
    funder: 'GFUNDER',
    beneficiaryRef: 'ab'.repeat(32),
    provider: {
      address: 'GCLINIC1',
      name: 'Ikeja General Clinic',
      country: 'NG',
    },
    serviceCode: 101,
    serviceLabel: 'Outpatient consult',
    amount: '30000000',
    amountDisplay: '3.00',
    status: 'Settled',
    createdAt: '2026-05-01T00:00:00.000Z',
    expiresAt: '2026-06-01T00:00:00.000Z',
    claimedAt: null,
    attestedAt: null,
    disputeDeadline: null,
    settledNet: '29000000',
    settledFee: '1000000',
    disputeReason: null,
    refundableAt: null,
    isSettleable: false,
    isRefundable: false,
    ...overrides,
  };
}

describe('recommendVouchers (#584)', () => {
  it('prefers a clinic and service the funder used before', () => {
    const known = provider({ address: 'GCLINIC1', name: 'Known clinic' });
    const other = provider({
      address: 'GCLINIC2',
      name: 'Other clinic',
      country: 'KE',
      services: [
        {
          code: 202,
          label: 'Maternity check',
          price: '50000000',
          priceDisplay: '5.00',
          active: true,
        },
      ],
    });

    const result = recommendVouchers(
      [other, known],
      [voucher()],
      4,
    );

    expect(result[0]?.provider.address).toBe('GCLINIC1');
    expect(result[0]?.reasons).toEqual(['past-clinic', 'past-service', 'region']);
  });

  it('does not suggest a pair with an active voucher', () => {
    const result = recommendVouchers(
      [provider()],
      [voucher({ status: 'Claimed' })],
      4,
    );
    expect(result).toEqual([]);
  });

  it('suggests high-impact opportunities when the funder has no history', () => {
    const result = recommendVouchers([provider()], [], 4);
    expect(result).toHaveLength(1);
    expect(result[0]?.reasons).toContain('high-impact');
  });

  it('ignores pending and suspended clinics and inactive services', () => {
    const result = recommendVouchers(
      [
        provider({ address: 'GPENDING', status: 'Pending' }),
        provider({
          address: 'GINACTIVE',
          services: [
            {
              code: 101,
              label: 'Closed service',
              price: '100',
              priceDisplay: '0.00',
              active: false,
            },
          ],
        }),
      ],
      [],
      4,
    );
    expect(result).toEqual([]);
  });

  it('is deterministic and respects the limit', () => {
    const providers = [
      provider({ address: 'GB', name: 'Beta Clinic' }),
      provider({ address: 'GA', name: 'Alpha Clinic' }),
    ];
    const first = recommendVouchers(providers, [], 1);
    const again = recommendVouchers([...providers].reverse(), [], 1);
    expect(first).toEqual(again);
    expect(first).toHaveLength(1);
    expect(first[0]?.provider.name).toBe('Alpha Clinic');
  });
});
