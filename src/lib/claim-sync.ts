import type { QueuedTx } from './offline-tx';

/**
 * What the clinic desk should be told about its offline claims (#557).
 *
 * One state for the whole queue, so the indicator reads at a glance: a claim
 * being sent comes first, then a failed one the desk has to act on, then the
 * network itself, then plain waiting.
 */
export type ClaimSyncState =
  'syncing' | 'attention' | 'offline' | 'waiting' | 'synced';

export type ClaimSync = {
  state: ClaimSyncState;
  /** Claims still to be sent, including the ones being sent now. */
  waiting: number;
  failed: number;
};

export function claimSync(queue: QueuedTx[], online: boolean): ClaimSync {
  const failed = queue.filter((tx) => tx.status === 'failed').length;
  const state: ClaimSyncState = queue.some((tx) => tx.status === 'submitting')
    ? 'syncing'
    : failed > 0
      ? 'attention'
      : !online
        ? 'offline'
        : queue.length > 0
          ? 'waiting'
          : 'synced';
  return { state, waiting: queue.length, failed };
}
