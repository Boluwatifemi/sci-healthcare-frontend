import { describe, expect, it } from 'vitest';

import { claimSync } from './claim-sync';
import type { QueuedTx, QueuedTxStatus } from './offline-tx';

function tx(id: string, status: QueuedTxStatus): QueuedTx {
  return {
    id,
    kind: 'claim',
    voucherId: id,
    provider: 'GCLINIC',
    xdr: 'AAAA',
    validUntil: 0,
    createdAt: 0,
    status,
  };
}

describe('claimSync (#557)', () => {
  it('is synced when nothing is queued and the network is up', () => {
    expect(claimSync([], true)).toEqual({
      state: 'synced',
      waiting: 0,
      failed: 0,
    });
  });

  it('says offline when the network is down, even with an empty queue', () => {
    expect(claimSync([], false).state).toBe('offline');
  });

  it('counts queued claims as waiting while online', () => {
    expect(claimSync([tx('1', 'queued'), tx('2', 'queued')], true)).toEqual({
      state: 'waiting',
      waiting: 2,
      failed: 0,
    });
  });

  it('puts a claim being sent ahead of everything else', () => {
    const queue = [tx('1', 'failed'), tx('2', 'submitting')];
    expect(claimSync(queue, false).state).toBe('syncing');
  });

  it('asks for attention on a failed claim, online or not', () => {
    expect(claimSync([tx('1', 'failed'), tx('2', 'queued')], true)).toEqual({
      state: 'attention',
      waiting: 2,
      failed: 1,
    });
    expect(claimSync([tx('1', 'failed')], false).state).toBe('attention');
  });
});
