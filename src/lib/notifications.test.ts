import { afterEach, describe, expect, it } from 'vitest';

import type { ReadyStatus, Voucher } from './api';
import type { HistoryRow } from './wallet-history';
import { buildNotifications, markNotificationsRead } from './notifications';
import { STORAGE_KEYS } from './storage';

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

function voucher(overrides: Partial<Voucher> = {}): Voucher {
  return {
    id: '2',
    funder: 'GCFUNDER',
    beneficiaryRef: 'ab'.repeat(32),
    provider: { address: 'GCLINIC', name: 'Community Clinic', country: 'NG' },
    serviceCode: 101,
    serviceLabel: 'Consultation',
    amount: '30000000',
    amountDisplay: '3.00',
    status: 'Disputed',
    createdAt: '2026-06-02T10:00:00.000Z',
    expiresAt: '2026-07-02T10:00:00.000Z',
    claimedAt: null,
    attestedAt: null,
    disputeDeadline: null,
    settledNet: null,
    settledFee: null,
    isSettleable: false,
    isRefundable: false,
    ...overrides,
  };
}

function historyRow(overrides: Partial<HistoryRow> = {}): HistoryRow {
  return {
    key: '1:created:HASH',
    event: 'voucher_created',
    label: 'Funded',
    detail: 'USDC moved into escrow',
    at: '2026-06-01T10:00:00.000Z',
    timeMs: Date.parse('2026-06-01T10:00:00.000Z'),
    ledger: 1,
    txHash: 'HASH',
    voucherId: '1',
    clinicName: 'Community Clinic',
    serviceLabel: 'Consultation',
    amount: '30000000',
    amountDisplay: '3.00',
    roles: ['funder'],
    actor: 'wallet',
    actorLabel: 'Signed by you',
    ...overrides,
  };
}

afterEach(() => {
  globalThis.window = originalWindow;
});

describe('buildNotifications', () => {
  it('creates voucher, dispute, and live system notices without losing a dispute alert', () => {
    const ready: ReadyStatus = {
      status: 'degraded',
      checks: { database: true, lagLedgers: 4, gapDetected: false },
    };
    const items = buildNotifications({
      rows: [historyRow()],
      vouchers: [voucher()],
      ready,
    });

    expect(items.map((item) => item.category)).toEqual([
      'dispute',
      'voucher',
      'system',
    ]);
    expect(items.find((item) => item.category === 'dispute')?.href).toBe(
      '/vouchers/2',
    );
    expect(items.find((item) => item.category === 'system')?.title).toBe(
      'System service degraded',
    );
  });

  it('uses a current-status notice when a voucher has no indexed events', () => {
    const items = buildNotifications({
      rows: [],
      vouchers: [voucher({ id: '9', status: 'Settled' })],
      ready: null,
    });

    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe('Voucher update: Settled');
  });
});

describe('notification read state', () => {
  it('persists read IDs and reports when browser storage is unavailable', () => {
    installStorage();

    expect(markNotificationsRead(['event:1', 'system:readiness:ready'])).toBe(
      true,
    );
    expect(JSON.parse(stored[STORAGE_KEYS.NOTIFICATIONS_READ] ?? '[]')).toEqual([
      'event:1',
      'system:readiness:ready',
    ]);
  });
});
