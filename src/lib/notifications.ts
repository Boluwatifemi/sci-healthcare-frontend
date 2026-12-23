import { useSyncExternalStore } from 'react';

import type { ReadyStatus, Voucher } from './api';
import type { HistoryRow } from './wallet-history';
import { describeLag, readinessProblems } from './status';
import { getStorageItem, setStorageItem, STORAGE_KEYS } from './storage';

export type NotificationCategory = 'voucher' | 'dispute' | 'system';

export type AppNotification = {
  id: string;
  category: NotificationCategory;
  title: string;
  detail: string;
  at: string | null;
  href: string | null;
};

function isoDate(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  return typeof value === 'string' ? value : value.toISOString();
}

export function buildNotifications({
  rows,
  vouchers,
  ready,
}: {
  rows: HistoryRow[];
  vouchers: Voucher[];
  ready: ReadyStatus | null;
}): AppNotification[] {
  const notifications: AppNotification[] = [];
  const vouchersWithEvents = new Set(rows.map((row) => row.voucherId));
  const vouchersWithDisputeEvents = new Set(
    rows
      .filter((row) => row.event === 'voucher_disputed')
      .map((row) => row.voucherId),
  );

  for (const row of rows) {
    const disputed = row.event === 'voucher_disputed';
    notifications.push({
      id: `event:${row.key}`,
      category: disputed ? 'dispute' : 'voucher',
      title: disputed ? 'Dispute alert' : row.label,
      detail: `Voucher #${row.voucherId}: ${row.detail}`,
      at: row.at,
      href: `/vouchers/${encodeURIComponent(row.voucherId)}`,
    });
  }

  for (const voucher of vouchers) {
    const disputed = voucher.status === 'Disputed';
    if (
      (disputed && vouchersWithDisputeEvents.has(voucher.id)) ||
      (!disputed && vouchersWithEvents.has(voucher.id))
    ) {
      continue;
    }
    notifications.push({
      id: `voucher:${voucher.id}:${voucher.status.toLowerCase()}`,
      category: disputed ? 'dispute' : 'voucher',
      title: disputed
        ? 'Dispute alert'
        : `Voucher update: ${voucher.status}`,
      detail: `Voucher #${voucher.id} is currently ${voucher.status.toLowerCase()}.`,
      at: isoDate(voucher.createdAt),
      href: `/vouchers/${encodeURIComponent(voucher.id)}`,
    });
  }

  if (ready) {
    const lag = describeLag(ready.checks.lagLedgers);
    notifications.push({
      id: `system:readiness:${ready.status}`,
      category: 'system',
      title:
        ready.status === 'ready'
          ? 'System operational'
          : 'System service degraded',
      detail:
        ready.status === 'degraded'
          ? [...readinessProblems(ready), `Indexer lag: ${lag}.`].join(' ')
          : `The indexer is reporting ready. Indexer lag: ${lag}.`,
      at: null,
      href: '/status',
    });
  }

  return notifications.sort((a, b) => {
    const parsedATime = a.at ? Date.parse(a.at) : Number.NaN;
    const parsedBTime = b.at ? Date.parse(b.at) : Number.NaN;
    const aTime = Number.isFinite(parsedATime)
      ? parsedATime
      : Number.NEGATIVE_INFINITY;
    const bTime = Number.isFinite(parsedBTime)
      ? parsedBTime
      : Number.NEGATIVE_INFINITY;
    if (aTime !== bTime) return bTime - aTime;
    return a.id.localeCompare(b.id);
  });
}

const READ_ID_LIMIT = 200;
const readListeners = new Set<() => void>();

function parseReadIds(stored: string | null): string[] {
  if (!stored) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string').slice(0, READ_ID_LIMIT)
      : [];
  } catch {
    return [];
  }
}

function getReadSnapshot(): string {
  return getStorageItem(STORAGE_KEYS.NOTIFICATIONS_READ) ?? '[]';
}

function getServerReadSnapshot(): string {
  return '[]';
}

function subscribeRead(listener: () => void): () => void {
  readListeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEYS.NOTIFICATIONS_READ) listener();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    readListeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

export function useReadNotificationIds(): string[] {
  const stored = useSyncExternalStore(
    subscribeRead,
    getReadSnapshot,
    getServerReadSnapshot,
  );
  return parseReadIds(stored);
}

export function markNotificationsRead(ids: string[]): boolean {
  const current = new Set(parseReadIds(getReadSnapshot()));
  ids.forEach((id) => current.add(id));
  const saved = setStorageItem(
    STORAGE_KEYS.NOTIFICATIONS_READ,
    JSON.stringify([...current].slice(-READ_ID_LIMIT)),
  );
  if (saved) readListeners.forEach((listener) => listener());
  return saved;
}
