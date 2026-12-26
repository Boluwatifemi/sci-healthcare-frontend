import { afterEach, describe, expect, it } from 'vitest';

import {
  addToBatch,
  createRepeatGuard,
  removeFromBatch,
  REPEAT_SCAN_WINDOW_MS,
  scanBatch,
  SCAN_BATCH_LIMIT,
} from './scan-batch';

describe('scan batch (#491)', () => {
  afterEach(() => scanBatch.clear());

  it('adds each voucher once, in scan order', () => {
    let batch: readonly string[] = [];
    ({ batch } = addToBatch(batch, '42'));
    ({ batch } = addToBatch(batch, '43'));
    const again = addToBatch(batch, '42');
    expect(again.result).toBe('duplicate');
    expect(again.batch).toBe(batch);
    expect(batch).toEqual(['42', '43']);
  });

  it('stops at the batch limit', () => {
    const full = Array.from({ length: SCAN_BATCH_LIMIT }, (_, i) => String(i));
    expect(addToBatch(full, 'extra')).toEqual({ batch: full, result: 'full' });
  });

  it('removes a voucher and leaves an unknown id alone', () => {
    const batch = ['42', '43'];
    expect(removeFromBatch(batch, '42')).toEqual(['43']);
    expect(removeFromBatch(batch, '99')).toBe(batch);
  });

  it('counts a code held in view once, and again after it leaves', () => {
    const fresh = createRepeatGuard();
    expect(fresh('a', 0)).toBe(true);
    // The same pass on the next frames, for longer than the window overall.
    expect(fresh('a', 100)).toBe(false);
    expect(fresh('a', REPEAT_SCAN_WINDOW_MS)).toBe(false);
    expect(fresh('a', REPEAT_SCAN_WINDOW_MS * 2)).toBe(false);
    // A different pass is new straight away.
    expect(fresh('b', REPEAT_SCAN_WINDOW_MS * 2 + 10)).toBe(true);
    expect(fresh('a', REPEAT_SCAN_WINDOW_MS * 2 + 20)).toBe(true);
    // Shown again after being out of view for the whole window.
    expect(fresh('a', REPEAT_SCAN_WINDOW_MS * 4)).toBe(true);
  });

  it('keeps the batch in memory without session storage', () => {
    expect(scanBatch.add('42')).toBe('added');
    expect(scanBatch.add('42')).toBe('duplicate');
    expect(scanBatch.add('7')).toBe('added');
    expect(scanBatch.get()).toEqual(['42', '7']);
    scanBatch.remove('42');
    expect(scanBatch.get()).toEqual(['7']);
    scanBatch.clear();
    expect(scanBatch.get()).toEqual([]);
  });
});
