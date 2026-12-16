import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  acknowledgeInterruptedTransaction,
  isFresh,
  LAST_SCREEN_TTL_MS,
  parseLastScreen,
  readLastScreen,
  recordLastScreen,
  screenPath,
  screenToRestore,
  type LastScreen,
  type RestoreContext,
} from './session-restore';

const CLINIC = 'GCATS5YOVB6ROX2WUNKGNQ2MP3GMXDMKSG2O4N5CLX3A6W4PZGZZI55U';
const NOW = 1_800_000_000_000;

function context(overrides: Partial<RestoreContext> = {}): RestoreContext {
  return {
    pathname: '/',
    search: '',
    navigationType: 'reload',
    standalone: false,
    offline: false,
    transactionPending: false,
    saved: { path: '/my', savedAt: NOW - 60_000, txPending: false },
    now: NOW,
    ...overrides,
  };
}

describe('screenPath', () => {
  it('keeps the app’s own screens', () => {
    expect(screenPath('/my', '')).toBe('/my');
    expect(screenPath('/my/transactions', '')).toBe('/my/transactions');
    expect(screenPath('/attest', '')).toBe('/attest');
    expect(screenPath(`/clinics/${CLINIC}`, '')).toBe(`/clinics/${CLINIC}`);
    expect(screenPath('/vouchers/42', '')).toBe('/vouchers/42');
    expect(screenPath('/', '')).toBe('/');
  });

  it('refuses screens that only make sense opened on purpose, and unknown paths', () => {
    expect(screenPath('/my/print', '')).toBeNull();
    expect(screenPath('/diagnostics', '')).toBeNull();
    expect(screenPath('/vouchers/not-a-number', '')).toBeNull();
    expect(screenPath('/clinics/lowercase', '')).toBeNull();
    expect(screenPath('/somewhere-else', '')).toBeNull();
  });

  it('keeps view filters and drops everything that could start an action', () => {
    expect(screenPath('/my', '?status=Funded&sort=expiry')).toBe(
      '/my?status=Funded&sort=expiry',
    );
    expect(screenPath('/', '?q=ikeja&country=NG')).toBe('/?q=ikeja&country=NG');
    expect(
      screenPath(
        `/clinics/${CLINIC}`,
        '?amount=1000&xdr=AAAA&callback=https://x&msg=hi&service=101',
      ),
    ).toBe(`/clinics/${CLINIC}?service=101`);
    expect(screenPath('/my', '?beneficiaryRef=abc')).toBe('/my');
  });
});

describe('parseLastScreen', () => {
  it('reads a valid record', () => {
    expect(
      parseLastScreen(
        JSON.stringify({ path: '/attest', savedAt: NOW, txPending: true }),
      ),
    ).toEqual({ path: '/attest', savedAt: NOW, txPending: true });
  });

  it('re-validates the stored path, which anyone can edit', () => {
    const parse = (path: unknown) =>
      parseLastScreen(JSON.stringify({ path, savedAt: NOW }));
    expect(parse('//evil.example/my')).toBeNull();
    expect(parse('https://evil.example/my')).toBeNull();
    expect(parse('javascript:alert(1)')).toBeNull();
    expect(parse('/my/print')).toBeNull();
    expect(parse(42)).toBeNull();
    expect(parse('/my?xdr=AAAA&status=Funded')).toEqual({
      path: '/my?status=Funded',
      savedAt: NOW,
      txPending: false,
    });
  });

  it('treats corrupt values as nothing', () => {
    expect(parseLastScreen(null)).toBeNull();
    expect(parseLastScreen('{')).toBeNull();
    expect(parseLastScreen('null')).toBeNull();
    expect(parseLastScreen(JSON.stringify({ path: '/my' }))).toBeNull();
  });
});

describe('isFresh', () => {
  const at = (savedAt: number): LastScreen => ({
    path: '/my',
    savedAt,
    txPending: false,
  });

  it('accepts a screen inside the window and rejects one outside it', () => {
    expect(isFresh(at(NOW - LAST_SCREEN_TTL_MS), NOW)).toBe(true);
    expect(isFresh(at(NOW - LAST_SCREEN_TTL_MS - 1), NOW)).toBe(false);
  });

  it('rejects a timestamp far in the future', () => {
    expect(isFresh(at(NOW + 10 * 60_000), NOW)).toBe(false);
  });
});

describe('screenToRestore', () => {
  it('returns to the last screen after a reload on the start screen', () => {
    expect(screenToRestore(context())).toBe('/my');
  });

  it('returns to it when the installed app is relaunched', () => {
    expect(
      screenToRestore(context({ navigationType: 'navigate', standalone: true })),
    ).toBe('/my');
  });

  it('returns to it when the offline shell was served', () => {
    expect(
      screenToRestore(context({ navigationType: 'navigate', offline: true })),
    ).toBe('/my');
  });

  it('stays put when someone opens / in a browser tab on purpose', () => {
    expect(screenToRestore(context({ navigationType: 'navigate' }))).toBeNull();
  });

  it('never overrides a URL that already names a screen', () => {
    expect(screenToRestore(context({ pathname: '/stats' }))).toBeNull();
    expect(screenToRestore(context({ search: '?q=lagos' }))).toBeNull();
  });

  it('never moves the user while a transaction is in flight', () => {
    expect(screenToRestore(context({ transactionPending: true }))).toBeNull();
  });

  it('ignores a stale screen and the start screen itself', () => {
    expect(
      screenToRestore(
        context({
          saved: {
            path: '/my',
            savedAt: NOW - LAST_SCREEN_TTL_MS - 1,
            txPending: false,
          },
        }),
      ),
    ).toBeNull();
    expect(
      screenToRestore(
        context({ saved: { path: '/', savedAt: NOW, txPending: false } }),
      ),
    ).toBeNull();
    expect(
      screenToRestore(
        context({
          saved: { path: '/?q=ikeja', savedAt: NOW, txPending: false },
        }),
      ),
    ).toBeNull();
    expect(screenToRestore(context({ saved: null }))).toBeNull();
  });

  it('restores the screen, not the transaction, after an interrupted write', () => {
    expect(
      screenToRestore(
        context({
          saved: { path: `/clinics/${CLINIC}`, savedAt: NOW, txPending: true },
        }),
      ),
    ).toBe(`/clinics/${CLINIC}`);
  });
});

describe('localStorage round trip', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubStorage(): Record<string, string> {
    const store: Record<string, string> = {};
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => {
          store[k] = v;
        },
        removeItem: (k: string) => {
          delete store[k];
        },
      },
    });
    return store;
  }

  it('records screens and ignores ones it should not return to', () => {
    stubStorage();
    recordLastScreen('/attest', '', { now: NOW });
    recordLastScreen('/my/print', '', { now: NOW + 1 });
    expect(readLastScreen()).toEqual({
      path: '/attest',
      savedAt: NOW,
      txPending: false,
    });
  });

  it('clears the in-flight flag once acknowledged, keeping the screen', () => {
    stubStorage();
    recordLastScreen('/my', '?status=Funded', { now: NOW, txPending: true });
    expect(readLastScreen()?.txPending).toBe(true);
    acknowledgeInterruptedTransaction();
    expect(readLastScreen()).toEqual({
      path: '/my?status=Funded',
      savedAt: NOW,
      txPending: false,
    });
  });
});
