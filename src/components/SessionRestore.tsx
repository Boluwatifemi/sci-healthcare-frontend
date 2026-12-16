'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

import { useLocaleContext } from '@/i18n/LocaleContext';
import {
  isTransactionPending,
  subscribePendingTransactions,
} from '@/lib/pending-tx';
import {
  acknowledgeInterruptedTransaction,
  isFresh,
  readLastScreen,
  recordLastScreen,
  screenToRestore,
} from '@/lib/session-restore';

import { useToast } from './Toast';

/**
 * Returns the user to the screen they were on after a reload, a relaunch of
 * the installed app, or a reconnect from the offline shell (#499).
 *
 * The rules — which screens, which query parameters, when — are in
 * `src/lib/session-restore.ts`. This component only reads the browser's
 * situation once per document, asks those rules, and navigates with
 * `router.replace`, which renders a screen and does nothing else: no
 * transaction is rebuilt, simulated or signed.
 *
 * If a write was in flight when the page went away, it is not replayed.
 * The user is told so, with a link to their wallet history, which is where
 * they can see whether it reached the network.
 *
 * Mounted once in the root layout, inside the toast provider.
 */

/** Once per document: a remount (e.g. a layout error reset) is not a relaunch. */
let decided = false;

function navigationType(): string | null {
  try {
    const [entry] = performance.getEntriesByType(
      'navigation',
    ) as PerformanceNavigationTiming[];
    return entry?.type ?? null;
  } catch {
    return null;
  }
}

function isStandalone(): boolean {
  try {
    if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
  } catch {
    // matchMedia unavailable: treat as a browser tab.
  }
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function SessionRestore() {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const { t } = useLocaleContext();
  // True while a restore is waiting (offline, for the network to return):
  // the start screen must not be recorded over the screen it is restoring.
  const restoring = useRef(false);

  // Decide once, before anything is recorded for this document.
  useEffect(() => {
    if (decided) return;
    decided = true;

    const saved = readLastScreen();
    const now = Date.now();

    if (saved?.txPending && isFresh(saved, now)) {
      toast.error(
        <span>
          {t('sessionRestore.interruptedTx')}{' '}
          <Link href="/my/transactions" className="font-medium underline">
            {t('sessionRestore.viewHistory')}
          </Link>
        </span>,
      );
      acknowledgeInterruptedTransaction();
    }

    const offline = navigator.onLine === false;
    const target = screenToRestore({
      pathname: window.location.pathname,
      search: window.location.search,
      navigationType: navigationType(),
      standalone: isStandalone(),
      offline,
      transactionPending: isTransactionPending(),
      saved,
      now,
    });
    if (!target) return;

    // Stays set until the restored route commits (the pathname effect below
    // clears it), so `/` is never recorded over the screen being restored.
    restoring.current = true;
    const go = () => {
      // The user may have moved on while waiting, or started a write.
      if (window.location.pathname !== '/' || isTransactionPending()) {
        restoring.current = false;
        return;
      }
      router.replace(target);
      toast.info(t('sessionRestore.restored'));
    };

    if (offline) {
      // The offline shell: the screen's data cannot load yet, so wait for
      // the network and go then. Not removed on cleanup: this runs once per
      // document, and a development double-mount must not lose it.
      window.addEventListener('online', go, { once: true });
    } else {
      go();
    }
  }, [router, t, toast]);

  // Remember each screen as it is shown, with the in-flight flag.
  useEffect(() => {
    if (restoring.current && pathname === '/') return;
    restoring.current = false;
    recordLastScreen(window.location.pathname, window.location.search, {
      txPending: isTransactionPending(),
    });
  }, [pathname]);

  // Keep the record current: filters written with the History API, the
  // moment a write starts or ends, and the moment the page is hidden (the
  // last reliable event on a phone before the app is killed).
  useEffect(() => {
    const record = () => {
      if (restoring.current) return;
      recordLastScreen(window.location.pathname, window.location.search, {
        txPending: isTransactionPending(),
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') record();
    };
    // Called immediately with the current state; skip that first call so it
    // does not race the pathname effect above.
    let first = true;
    const unsubscribe = subscribePendingTransactions(() => {
      if (first) {
        first = false;
        return;
      }
      record();
    });
    window.addEventListener('pagehide', record);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      unsubscribe();
      window.removeEventListener('pagehide', record);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return null;
}
