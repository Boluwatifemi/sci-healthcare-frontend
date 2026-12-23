'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';

import { formatDate } from '@/lib/amounts';
import { discardQueuedClaim, flushClaimQueue } from '@/lib/claim-queue';
import { claimSync, type ClaimSyncState } from '@/lib/claim-sync';
import {
  listQueuedTxs,
  subscribeQueuedTxs,
  type QueuedTx,
} from '@/lib/offline-tx';
import { useLocaleContext } from '@/i18n/LocaleContext';

import { Alert, Button, Card } from './ui';

/**
 * The clinic's offline queue (#301).
 *
 * A claim signed while the connection was down is listed here until it is
 * submitted, so nothing is queued behind the user's back. Entries past their
 * time bound are removed and named in a separate notice: a discarded claim
 * looks exactly like a lost one unless the desk is told.
 */
const SYNC_STYLES: Record<ClaimSyncState, string> = {
  synced: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  waiting: 'bg-amber-50 text-amber-800 ring-amber-200',
  syncing: 'bg-blue-50 text-blue-700 ring-blue-200',
  offline: 'bg-slate-100 text-slate-600 ring-slate-200',
  attention: 'bg-red-50 text-red-700 ring-red-200',
};

function SyncChip({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${className}`}
    >
      {children}
    </span>
  );
}

export function OfflineClaimQueue() {
  const { t } = useLocaleContext();
  const [queue, setQueue] = useState<QueuedTx[]>([]);
  const [submitted, setSubmitted] = useState<string[]>([]);
  const [online, setOnline] = useState(true);
  const [expired, setExpired] = useState<QueuedTx[]>([]);
  const [flushing, setFlushing] = useState(false);

  const flush = useCallback(async () => {
    setFlushing(true);
    try {
      const result = await flushClaimQueue();
      if (result.submitted.length > 0) {
        setSubmitted((previous) => [...previous, ...result.submitted]);
      }
      if (result.expired.length > 0) {
        setExpired((previous) => [...previous, ...result.expired]);
      }
    } finally {
      setFlushing(false);
      setQueue(listQueuedTxs());
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeQueuedTxs(setQueue);
    // Deferred so the flush's first state update is not a synchronous
    // setState inside this effect.
    const timer = window.setTimeout(() => void flush(), 0);

    const onOnline = () => {
      setOnline(true);
      void flush();
    };
    const onOffline = () => setOnline(false);
    // Deferred like the flush: the browser's current state, read after mount.
    const initial = window.setTimeout(() => setOnline(navigator.onLine), 0);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(initial);
      unsubscribe();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flush]);

  if (queue.length === 0 && expired.length === 0 && submitted.length === 0) {
    return null;
  }

  const sync = claimSync(queue, online);

  return (
    <section aria-labelledby="offline-queue" className="space-y-3">
      <div role="status" data-testid="claim-sync-status">
        <SyncChip className={SYNC_STYLES[sync.state]}>
          {t(`offlineQueue.sync.${sync.state}`, {
            count: sync.state === 'attention' ? sync.failed : sync.waiting,
          })}
        </SyncChip>
      </div>

      {expired.length > 0 && (
        <Alert kind="info">
          <strong>{t('offlineQueue.expiredTitle')}</strong>{' '}
          {t('offlineQueue.expired', { count: expired.length })}
        </Alert>
      )}

      {queue.length > 0 && (
        <Card className="space-y-3 p-5">
          <div>
            <h2 id="offline-queue" className="text-lg font-semibold">
              {t('offlineQueue.title')}
            </h2>
            <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
              {t('offlineQueue.note')}
            </p>
          </div>

          <ul className="divide-y divide-[var(--color-line)]">
            {queue.map((tx) => (
              <li
                key={tx.id}
                className="flex flex-wrap items-start justify-between gap-3 py-3"
              >
                <div>
                  <div className="flex items-center gap-2 font-medium">
                    {t('offlineQueue.voucher', { id: tx.voucherId })}
                    <SyncChip
                      className={
                        SYNC_STYLES[
                          tx.status === 'submitting'
                            ? 'syncing'
                            : tx.status === 'failed'
                              ? 'attention'
                              : 'waiting'
                        ]
                      }
                    >
                      {tx.status === 'submitting'
                        ? t('offlineQueue.submitting')
                        : tx.status === 'failed'
                          ? t('offlineQueue.failedStatus')
                          : t('offlineQueue.queuedStatus')}
                    </SyncChip>
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
                    {tx.status === 'submitting'
                      ? t('offlineQueue.submitting')
                      : tx.status === 'failed'
                        ? t('offlineQueue.failed', {
                            error: tx.error ?? t('offlineQueue.queuedStatus'),
                          })
                        : t('offlineQueue.queuedStatus')}
                    {' · '}
                    {t('offlineQueue.validUntil', {
                      time: formatDate(new Date(tx.validUntil)),
                    })}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="ghost"
                    disabled={flushing || tx.status === 'submitting'}
                    onClick={() => void flush()}
                  >
                    {t('offlineQueue.submitNow')}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={flushing || tx.status === 'submitting'}
                    onClick={() => {
                      discardQueuedClaim(tx.id);
                      setQueue(listQueuedTxs());
                    }}
                  >
                    {t('offlineQueue.discard')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {submitted.length > 0 && (
        <Card className="space-y-2 p-5">
          <h3 className="text-sm font-semibold">
            {t('offlineQueue.submittedTitle')}
          </h3>
          <ul className="space-y-1 text-sm">
            {submitted.map((voucherId, index) => (
              <li key={`${voucherId}-${index}`} className="flex gap-2">
                {t('offlineQueue.voucher', { id: voucherId })}
                <SyncChip className={SYNC_STYLES.synced}>
                  {t('offlineQueue.submittedStatus')}
                </SyncChip>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}
