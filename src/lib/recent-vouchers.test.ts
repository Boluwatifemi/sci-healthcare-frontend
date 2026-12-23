// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  addRecentVoucherId,
  getRecentVoucherIdsSnapshot,
  MAX_RECENT_VOUCHERS,
  parseRecentVoucherIds,
  rememberRecentVoucherId,
  subscribeRecentVoucherIds,
} from './recent-vouchers';

describe('addRecentVoucherId', () => {
  it('puts the viewed voucher first and removes any duplicate', () => {
    expect(addRecentVoucherId(['12', '7', '4'], '7')).toEqual(['7', '12', '4']);
  });

  it('keeps only the ten most recent numeric ids', () => {
    const ids = Array.from({ length: MAX_RECENT_VOUCHERS }, (_, index) =>
      String(index + 1),
    );
    expect(addRecentVoucherId(ids, '11')).toEqual([
      '11',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
    ]);
  });

  it('does not add an invalid id', () => {
    expect(addRecentVoucherId(['8', '3'], '../patient')).toEqual(['8', '3']);
  });
});

describe('the stored list', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });
  const stored = () => parseRecentVoucherIds(getRecentVoucherIdsSnapshot());

  it('remembers vouchers, newest first, and tells the page', () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeRecentVoucherIds(onChange);
    rememberRecentVoucherId('7');
    rememberRecentVoucherId('12');
    expect(stored()).toEqual(['12', '7']);
    expect(onChange).toHaveBeenCalledTimes(2);

    unsubscribe();
    rememberRecentVoucherId('13');
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('ignores an id that is not a number', () => {
    rememberRecentVoucherId('../patient');
    expect(stored()).toEqual([]);
  });

  it('survives blocked storage without claiming a change (#511)', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const onChange = vi.fn();
    const unsubscribe = subscribeRecentVoucherIds(onChange);
    rememberRecentVoucherId('7');
    expect(stored()).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
    unsubscribe();
  });

  it.each(['', 'not json', '{"a":1}', '[1, null, "x"]'])(
    'reads %o as empty',
    (snapshot) => {
      expect(parseRecentVoucherIds(snapshot)).toEqual([]);
    },
  );
});
