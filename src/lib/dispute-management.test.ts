import { describe, expect, it } from 'vitest';

import type { Voucher } from './api';
import {
  defaultDisputePriority,
  filterAndSortDisputes,
} from './dispute-management';

function voucher(id: string, reason: number): Voucher {
  return {
    id,
    status: 'Disputed',
    disputeReason: reason,
    provider: {
      name: id === '1' ? 'Ikeja Clinic' : 'Lekki Clinic',
      country: 'NG',
    },
  } as Voucher;
}

describe('dispute management helpers', () => {
  it('assigns a review priority from the public dispute reason', () => {
    expect(defaultDisputePriority(1)).toBe('high');
    expect(defaultDisputePriority(4)).toBe('low');
    expect(defaultDisputePriority(3)).toBe('normal');
  });

  it('filters by public case details and sorts by selected priority', () => {
    const cases = [voucher('1', 4), voucher('2', 2), voucher('3', 1)];
    expect(
      filterAndSortDisputes(cases, 'clinic', {
        '1': 'high',
        '2': 'low',
      }).map((item) => item.id),
    ).toEqual(['1', '3', '2']);
    expect(filterAndSortDisputes(cases, 'ikeja').map((item) => item.id)).toEqual([
      '1',
    ]);
  });
});
