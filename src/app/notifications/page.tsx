'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

import { Alert, Button, Card, Empty } from '@/components/ui';
import { formatDate } from '@/lib/amounts';
import { useLiveUpdates, useReady, useWalletHistory } from '@/lib/hooks';
import {
  buildNotifications,
  markNotificationsRead,
  useReadNotificationIds,
  type NotificationCategory,
} from '@/lib/notifications';
import { useWallet } from '@/lib/wallet';

type InboxFilter = 'all' | 'unread' | NotificationCategory;

const FILTERS: { id: InboxFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'voucher', label: 'Voucher updates' },
  { id: 'dispute', label: 'Disputes' },
  { id: 'system', label: 'System' },
];

const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  voucher: 'Voucher',
  dispute: 'Dispute',
  system: 'System',
};

export default function NotificationsPage() {
  const { address } = useWallet();
  const history = useWalletHistory(address);
  const { ready, error: readyError } = useReady({
    refreshInterval: 30_000,
    shouldRetryOnError: false,
  });
  const readIds = useReadNotificationIds();
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [storageError, setStorageError] = useState<string | null>(null);
  useLiveUpdates();

  const notifications = useMemo(
    () =>
      buildNotifications({
        rows: history.rows,
        vouchers: history.vouchers,
        ready,
      }),
    [history.rows, history.vouchers, ready],
  );
  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const unread = notifications.filter((item) => !readSet.has(item.id));
  const visible = notifications.filter((item) => {
    if (filter === 'unread') return !readSet.has(item.id);
    if (filter === 'all') return true;
    return item.category === filter;
  });

  function markRead(id: string) {
    setStorageError(null);
    if (!markNotificationsRead([id])) {
      setStorageError('Read state could not be saved in this browser.');
    }
  }

  function markAllRead() {
    setStorageError(null);
    if (!markNotificationsRead(unread.map((item) => item.id))) {
      setStorageError('Read state could not be saved in this browser.');
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Notifications
          </h1>
          <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
            Voucher activity, dispute alerts, and live system status.
          </p>
        </div>
        <Button
          variant="ghost"
          disabled={unread.length === 0}
          onClick={markAllRead}
        >
          Mark all read
        </Button>
      </header>

      <Alert kind="info">
        Notifications are derived from this connected wallet&apos;s indexed
        voucher activity and the live service-readiness check. They are not
        email or push alerts; this app does not have a separate announcement
        feed.
      </Alert>

      {history.error && <Alert>{`Voucher activity could not be loaded: ${history.error}`}</Alert>}
      {history.eventsUnavailable && (
        <Alert kind="info">
          The indexer does not provide event history yet. Current voucher
          statuses are shown in place of event-by-event updates.
        </Alert>
      )}
      {readyError && (
        <Alert kind="error">{`System status could not be loaded: ${readyError}`}</Alert>
      )}
      {storageError && <Alert>{storageError}</Alert>}

      <div className="grid gap-5 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Notification filters">
          <ul className="flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0">
            {FILTERS.map((item) => {
              const count =
                item.id === 'unread'
                  ? unread.length
                  : item.id === 'all'
                    ? notifications.length
                    : notifications.filter(
                        (notification) => notification.category === item.id,
                      ).length;
              return (
                <li key={item.id} className="shrink-0">
                  <button
                    type="button"
                    aria-current={filter === item.id ? 'page' : undefined}
                    onClick={() => setFilter(item.id)}
                    className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 text-start text-sm ${
                      filter === item.id
                        ? 'bg-[var(--color-brand)] text-[var(--color-brand-text)]'
                        : 'border border-[var(--color-line)] bg-[var(--color-surface)] hover:bg-[var(--color-canvas)]'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span className="mono text-xs">{count}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <section aria-label="Notification inbox" className="min-w-0 space-y-3">
          {!address && notifications.length === 0 && !ready && (
            <Empty>
              Connect a wallet to receive voucher updates. System notices will
              appear here when the service status is available.
            </Empty>
          )}
          {history.isLoading && (
            <p role="status" className="text-sm text-[var(--color-ink-soft)]">
              Checking for voucher activity…
            </p>
          )}
          {!history.isLoading && visible.length === 0 && (
            <Empty>
              {filter === 'unread'
                ? 'You are all caught up.'
                : 'No notifications in this folder.'}
            </Empty>
          )}
          {visible.map((item) => {
            const isRead = readSet.has(item.id);
            return (
              <Card
                key={item.id}
                className={`p-4 sm:p-5 ${isRead ? 'opacity-75' : 'border-s-[3px] border-s-[var(--color-brand)]'}`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {!isRead && (
                        <span
                          aria-label="Unread"
                          className="h-2 w-2 rounded-full bg-[var(--color-brand)]"
                        />
                      )}
                      <span className="text-xs font-medium uppercase tracking-wide text-[var(--color-ink-soft)]">
                        {CATEGORY_LABELS[item.category]}
                      </span>
                      <span className="text-xs text-[var(--color-ink-soft)]">
                        {item.at ? formatDate(item.at) : 'Current status'}
                      </span>
                    </div>
                    <h2 className="mt-1 font-semibold">{item.title}</h2>
                    <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
                      {item.detail}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {item.href && (
                      <Link
                        href={item.href}
                        className="text-sm font-medium underline underline-offset-2"
                      >
                        Open
                      </Link>
                    )}
                    {!isRead && (
                      <button
                        type="button"
                        onClick={() => markRead(item.id)}
                        className="min-h-11 rounded-lg px-3 text-sm font-medium text-[var(--color-ink-soft)] underline underline-offset-2 hover:text-[var(--color-ink)]"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </section>
      </div>
    </div>
  );
}
