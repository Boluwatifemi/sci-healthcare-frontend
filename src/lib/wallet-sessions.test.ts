import { afterEach, describe, expect, it } from 'vitest';

import { STORAGE_KEYS } from './storage';
import { readWalletActivity, recordWalletActivity } from './wallet-sessions';

const originalWindow = globalThis.window;
let stored: Record<string, string> = {};

function installStorage() {
  stored = {};
  globalThis.window = {
    localStorage: {
      getItem: (key: string) => stored[key] ?? null,
      setItem: (key: string, value: string) => {
        stored[key] = value;
      },
      removeItem: (key: string) => {
        delete stored[key];
      },
      clear: () => {
        stored = {};
      },
      key: () => null,
      length: 0,
    },
  } as unknown as Window & typeof globalThis;
}

afterEach(() => {
  globalThis.window = originalWindow;
});

describe('wallet session activity', () => {
  it('records connection metadata without storing an address and caps history', () => {
    installStorage();

    for (let index = 0; index < 22; index += 1) {
      recordWalletActivity(
        'connected',
        'Freighter',
        new Date(Date.UTC(2026, 0, index + 1)),
      );
    }

    const activity = readWalletActivity();
    expect(activity).toHaveLength(20);
    expect(activity[0]?.at).toBe('2026-01-22T00:00:00.000Z');
    expect(activity[0]?.walletName).toBe('Freighter');
    expect(stored[STORAGE_KEYS.WALLET_ACTIVITY]).not.toContain('GCFUNDER');
  });

  it('ignores malformed stored activity', () => {
    installStorage();
    stored[STORAGE_KEYS.WALLET_ACTIVITY] = '{not json';

    expect(readWalletActivity()).toEqual([]);
  });
});
