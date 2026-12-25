import { describe, expect, it } from 'vitest';

import {
  CHORD_WINDOW_MS,
  GO_TO,
  NEW_VOUCHER,
  chordDestination,
} from './keyboard-shortcuts';

describe('chordDestination (#547)', () => {
  it('maps the second key of a g chord to its page', () => {
    expect(chordDestination('m', 200)).toBe('/my');
    expect(chordDestination('C', 200)).toBe('/clinic');
    expect(chordDestination('t', CHORD_WINDOW_MS)).toBe('/my/transactions');
  });

  it('ignores a key that is not a chord key', () => {
    expect(chordDestination('z', 100)).toBeNull();
  });

  it('ignores a chord that timed out', () => {
    expect(chordDestination('m', CHORD_WINDOW_MS + 1)).toBeNull();
  });

  it('never reuses g or a single-key shortcut as a chord key', () => {
    const chordKeys = Object.keys(GO_TO);
    for (const taken of ['g', '/', '?', NEW_VOUCHER.key]) {
      expect(chordKeys).not.toContain(taken);
    }
  });
});
