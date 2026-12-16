import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MAX_REMEMBERED_SCREENS,
  parseScrollPositions,
  readScrollPosition,
  rememberScrollPosition,
  restoreStep,
  RESTORE_TIMEOUT_MS,
  saveScrollPosition,
  scrollKey,
} from './scroll-restoration';

describe('scrollKey', () => {
  it('keys a screen by its path and query', () => {
    expect(scrollKey('/my', '')).toBe('/my');
    expect(scrollKey('/my', '?status=Funded')).toBe('/my?status=Funded');
    expect(scrollKey('/', 'q=ikeja&country=NG')).toBe('/?q=ikeja&country=NG');
  });

  it('never stores a query that could carry patient material', () => {
    expect(scrollKey('/my', '?beneficiaryRef=abc')).toBe('/my');
    expect(scrollKey('/my', '?status=Funded&patientKey=x')).toBe('/my');
    expect(scrollKey('/sep7', '?xdr=AAAA')).toBe('/sep7');
  });
});

describe('parseScrollPositions', () => {
  it('reads what rememberScrollPosition writes', () => {
    const saved = rememberScrollPosition(new Map(), '/my', 1234.4);
    expect(parseScrollPositions(JSON.stringify([...saved]))).toEqual(
      new Map([['/my', 1234]]),
    );
  });

  it('treats corrupt or foreign values as empty', () => {
    expect(parseScrollPositions(null).size).toBe(0);
    expect(parseScrollPositions('not json').size).toBe(0);
    expect(parseScrollPositions('{"a":1}').size).toBe(0);
    expect(
      parseScrollPositions(
        JSON.stringify([['/ok', 10], ['/neg', -5], ['/nan', 'x'], [3, 4]]),
      ),
    ).toEqual(new Map([['/ok', 10]]));
  });
});

describe('rememberScrollPosition', () => {
  it('moves an updated screen to most recent', () => {
    let positions = rememberScrollPosition(new Map(), '/a', 1);
    positions = rememberScrollPosition(positions, '/b', 2);
    positions = rememberScrollPosition(positions, '/a', 3);
    expect([...positions]).toEqual([
      ['/b', 2],
      ['/a', 3],
    ]);
  });

  it('forgets the oldest screen past the limit', () => {
    let positions = new Map<string, number>();
    for (let i = 0; i <= MAX_REMEMBERED_SCREENS; i += 1) {
      positions = rememberScrollPosition(positions, `/s${i}`, i);
    }
    expect(positions.size).toBe(MAX_REMEMBERED_SCREENS);
    expect(positions.has('/s0')).toBe(false);
    expect(positions.get(`/s${MAX_REMEMBERED_SCREENS}`)).toBe(
      MAX_REMEMBERED_SCREENS,
    );
  });

  it('does not change the map it was given', () => {
    const original = new Map([['/a', 1]]);
    rememberScrollPosition(original, '/b', 2);
    expect([...original]).toEqual([['/a', 1]]);
  });

  it('stores a non-finite or negative offset as the top', () => {
    expect(rememberScrollPosition(new Map(), '/a', Number.NaN).get('/a')).toBe(0);
    expect(rememberScrollPosition(new Map(), '/a', -40).get('/a')).toBe(0);
  });
});

describe('restoreStep', () => {
  it('waits while the page is still too short', () => {
    expect(restoreStep({ target: 2000, scrollable: 300, elapsedMs: 50 })).toEqual(
      { scrollTo: null, done: false },
    );
  });

  it('scrolls to the target once the page is tall enough', () => {
    expect(
      restoreStep({ target: 2000, scrollable: 2400, elapsedMs: 300 }),
    ).toEqual({ scrollTo: 2000, done: true });
  });

  it('goes as far as it can when the page never grows', () => {
    expect(
      restoreStep({
        target: 2000,
        scrollable: 900,
        elapsedMs: RESTORE_TIMEOUT_MS,
      }),
    ).toEqual({ scrollTo: 900, done: true });
    expect(
      restoreStep({ target: 2000, scrollable: -10, elapsedMs: 99_999 }),
    ).toEqual({ scrollTo: 0, done: true });
  });
});

describe('session storage round trip', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('saves and reads per-screen offsets in sessionStorage', () => {
    const store: Record<string, string> = {};
    vi.stubGlobal('window', {
      sessionStorage: {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => {
          store[k] = v;
        },
        removeItem: (k: string) => {
          delete store[k];
        },
      },
    });

    expect(readScrollPosition('/my')).toBeNull();
    saveScrollPosition('/my', 1500);
    saveScrollPosition('/attest', 300);
    expect(readScrollPosition('/my')).toBe(1500);
    expect(readScrollPosition('/attest')).toBe(300);
    expect(Object.keys(store)).toEqual(['sci:scroll-positions']);
  });

  it('is a no-op when storage is unavailable', () => {
    vi.stubGlobal('window', {});
    expect(() => saveScrollPosition('/my', 10)).not.toThrow();
    expect(readScrollPosition('/my')).toBeNull();
  });
});
