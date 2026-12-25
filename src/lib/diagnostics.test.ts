import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  appendClientError,
  buildSupportBundle,
  clearClientErrors,
  formatSupportBundle,
  MAX_CLIENT_ERRORS,
  MAX_ERROR_MESSAGE_LENGTH,
  originOf,
  parseClientErrors,
  readClientErrors,
  recordClientError,
  sanitizeErrorMessage,
  scrubDiagnosticText,
  type SupportBundleInput,
} from './diagnostics';

const ADDRESS = 'GCFIRY65OQE7DFP5KLNS2PF2LVZMUZYJX4OZIEQ36N2IQANUB5XVYOJR';
const SECRET = 'SBK2VIYYSVG76E7VC3QHYARNFLY2EAQXDHRC7BMXBBGIFG74ARPRMNQM';
const REF = 'a'.repeat(64);
const XDR =
  'AAAAAgAAAABzdv3ojkzWHMD7KUoXhrPx0GH18vHKV0ZfqpMiEblG1gAAAGQAAAAAAAAAAQ==';

function input(overrides: Partial<SupportBundleInput> = {}): SupportBundleInput {
  return {
    now: new Date('2026-12-16T10:00:00.000Z'),
    app: { version: '0.2.0', commit: 'abc1234' },
    network: {
      name: 'testnet',
      passphrase: 'Test SDF Network ; September 2015',
      apiUrl: 'https://api.example.org/v1?token=hidden',
      rpcUrl: 'https://soroban-testnet.stellar.org/rpc',
    },
    wallet: { connected: true, type: 'Freighter' },
    flags: { testnet: true, analytics: false, sponsoredFees: true },
    environment: {
      locale: 'en',
      language: 'en-GB',
      online: true,
      standalone: false,
      lowBandwidth: false,
      serviceWorker: true,
      viewport: '1280x800',
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0',
    },
    recentErrors: [],
    ...overrides,
  };
}

describe('scrubDiagnosticText', () => {
  it('removes addresses, secret keys, references and XDR', () => {
    const text = `failed for ${ADDRESS} with ${SECRET} ref ${REF} xdr ${XDR} ?beneficiaryRef=card-123`;
    const scrubbed = scrubDiagnosticText(text);
    expect(scrubbed).not.toContain(ADDRESS);
    expect(scrubbed).not.toContain(SECRET);
    expect(scrubbed).not.toContain(REF);
    expect(scrubbed).not.toContain(XDR);
    expect(scrubbed).not.toContain('card-123');
    expect(scrubbed).toContain('failed for [redacted]');
  });

  it('leaves ordinary words alone', () => {
    expect(scrubDiagnosticText('Simulation failed: insufficient balance')).toBe(
      'Simulation failed: insufficient balance',
    );
  });
});

describe('sanitizeErrorMessage', () => {
  it('keeps the error type and message on one line', () => {
    expect(sanitizeErrorMessage(new TypeError('x is\n  not a function'))).toBe(
      'TypeError: x is not a function',
    );
    expect(sanitizeErrorMessage(new Error('plain'))).toBe('plain');
    expect(sanitizeErrorMessage('a string')).toBe('a string');
    expect(sanitizeErrorMessage({ code: 7 })).toBe('{"code":7}');
    expect(sanitizeErrorMessage(new Error(''))).toBe('Unknown error');
  });

  it('caps the length', () => {
    const long = sanitizeErrorMessage('word '.repeat(200));
    expect(long.length).toBe(MAX_ERROR_MESSAGE_LENGTH);
    expect(long.endsWith('…')).toBe(true);
  });

  it('scrubs what it keeps', () => {
    expect(sanitizeErrorMessage(new Error(`no account ${ADDRESS}`))).toBe(
      'no account [redacted]',
    );
  });
});

describe('client error log', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps only the most recent entries', () => {
    let entries = parseClientErrors(null);
    for (let i = 0; i < MAX_CLIENT_ERRORS + 3; i += 1) {
      entries = appendClientError(entries, {
        at: `t${i}`,
        route: '/',
        message: `e${i}`,
      });
    }
    expect(entries).toHaveLength(MAX_CLIENT_ERRORS);
    expect(entries[0]!.message).toBe('e3');
  });

  it('ignores corrupt stored values', () => {
    expect(parseClientErrors('nope')).toEqual([]);
    expect(parseClientErrors('[{"at":1}]')).toEqual([]);
  });

  it('records scrubbed errors against a normalized route, per tab', () => {
    const store: Record<string, string> = {};
    vi.stubGlobal('window', {
      location: { pathname: '/' },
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

    recordClientError(
      new Error(`lookup ${REF} failed`),
      `/clinics/${ADDRESS}`,
      new Date('2026-12-16T09:00:00.000Z'),
    );
    expect(readClientErrors()).toEqual([
      {
        at: '2026-12-16T09:00:00.000Z',
        route: '/clinics/[address]',
        message: 'lookup [redacted] failed',
      },
    ]);
    expect(JSON.stringify(store)).not.toContain(ADDRESS);

    clearClientErrors();
    expect(readClientErrors()).toEqual([]);
  });
});

describe('buildSupportBundle', () => {
  it('carries the details support asks for', () => {
    const bundle = buildSupportBundle(input());
    expect(bundle.app).toEqual({ version: '0.2.0', commit: 'abc1234' });
    expect(bundle.network.name).toBe('testnet');
    expect(bundle.wallet).toEqual({ connected: true, type: 'Freighter' });
    expect(bundle.featureFlags).toEqual({
      analytics: false,
      sponsoredFees: true,
      testnet: true,
    });
    expect(bundle.environment.language).toBe('en-GB');
  });

  it('keeps server origins only, never a path or query', () => {
    const bundle = buildSupportBundle(input());
    expect(bundle.network.api).toBe('https://api.example.org');
    expect(bundle.network.rpc).toBe('https://soroban-testnet.stellar.org');
    expect(originOf('not a url')).toBe('invalid');
  });

  it('says "none" rather than guessing when no wallet is connected', () => {
    expect(
      buildSupportBundle(input({ wallet: { connected: false, type: 'Freighter' } }))
        .wallet,
    ).toEqual({ connected: false, type: 'none' });
    expect(
      buildSupportBundle(input({ app: { version: undefined, commit: '' } })).app,
    ).toEqual({ version: 'unknown', commit: 'unknown' });
  });

  it('contains no secrets or patient data even when errors carried some', () => {
    const text = formatSupportBundle(
      buildSupportBundle(
        input({
          recentErrors: [
            {
              at: '2026-12-16T09:00:00.000Z',
              route: `/vouchers/42`,
              message: `sign failed ${SECRET} for ${ADDRESS} ref ${REF} ${XDR}`,
            },
          ],
        }),
      ),
    );
    for (const secret of [SECRET, ADDRESS, REF, XDR, 'token=hidden', '/vouchers/42']) {
      expect(text).not.toContain(secret);
    }
    expect(text).toContain('/vouchers/[id]');
    expect(text).toContain('sign failed [redacted]');
    // Still valid JSON for whoever reads it.
    expect(() => JSON.parse(text)).not.toThrow();
  });
});
