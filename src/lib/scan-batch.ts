import { useSyncExternalStore } from 'react';

/**
 * Batch scanning at the clinic desk (#491).
 *
 * A busy desk scans several patients' vouchers in a row and acts on them
 * afterwards. The batch is only a list of voucher ids, kept in session
 * storage so it survives opening a voucher and coming back. Presence codes are
 * not stored here: they go through `saveScannedPresenceCode`, which keeps them
 * in memory only, so a reload keeps the batch but not the codes.
 */

/** Large enough for a morning queue, small enough to review on one screen. */
export const SCAN_BATCH_LIMIT = 50;

/**
 * How long the same code must be out of view before it counts as a new scan.
 * The camera sees a held-up pass on every frame; without this the desk would
 * report "already in the batch" many times a second.
 */
export const REPEAT_SCAN_WINDOW_MS = 2500;

export type BatchAddResult = 'added' | 'duplicate' | 'full';

export function addToBatch(
  batch: readonly string[],
  voucherId: string,
): { batch: readonly string[]; result: BatchAddResult } {
  if (batch.includes(voucherId)) return { batch, result: 'duplicate' };
  if (batch.length >= SCAN_BATCH_LIMIT) return { batch, result: 'full' };
  return { batch: [...batch, voucherId], result: 'added' };
}

export function removeFromBatch(
  batch: readonly string[],
  voucherId: string,
): readonly string[] {
  return batch.includes(voucherId)
    ? batch.filter((id) => id !== voucherId)
    : batch;
}

/**
 * True when `value` should be handled as a new scan: it differs from the last
 * one, or the last one has been out of view for longer than `windowMs`. The
 * window slides while a code stays in view.
 */
export function createRepeatGuard(windowMs = REPEAT_SCAN_WINDOW_MS) {
  let last: string | null = null;
  let seenAt = Number.NEGATIVE_INFINITY;
  return (value: string, now: number): boolean => {
    const fresh = value !== last || now - seenAt > windowMs;
    last = value;
    seenAt = now;
    return fresh;
  };
}

const STORAGE_KEY = 'sci-scan-batch';
const EMPTY: readonly string[] = [];
const listeners = new Set<() => void>();
let snapshot: readonly string[] | null = null;

function read(): readonly string[] {
  if (snapshot) return snapshot;
  try {
    const parsed: unknown = JSON.parse(
      window.sessionStorage.getItem(STORAGE_KEY) ?? '[]',
    );
    snapshot = Array.isArray(parsed)
      ? parsed
          .filter((id): id is string => typeof id === 'string' && id !== '')
          .slice(0, SCAN_BATCH_LIMIT)
      : EMPTY;
  } catch {
    snapshot = EMPTY;
  }
  return snapshot;
}

function write(next: readonly string[]) {
  if (next === snapshot) return;
  snapshot = next;
  try {
    if (next.length === 0) window.sessionStorage.removeItem(STORAGE_KEY);
    else window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage disabled: the batch still lives for this page view.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const scanBatch = {
  get: read,
  add(voucherId: string): BatchAddResult {
    const { batch, result } = addToBatch(read(), voucherId);
    write(batch);
    return result;
  },
  remove(voucherId: string) {
    write(removeFromBatch(read(), voucherId));
  },
  clear() {
    write(EMPTY);
  },
};

/** The voucher ids scanned into the current batch, oldest first. */
export function useScanBatch(): readonly string[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}
