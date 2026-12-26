'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { Button, Card } from '@/components/ui';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { config, flags } from '@/lib/config';
import {
  buildSupportBundle,
  clearClientErrors,
  formatSupportBundle,
  readClientErrors,
  type SupportBundle,
} from '@/lib/diagnostics';
import { useNow } from '@/lib/hooks';
import { useLowBandwidth } from '@/lib/low-bandwidth';
import { useWallet } from '@/lib/wallet';

/**
 * Diagnostics (#500).
 *
 * One page, one button: copies a support bundle that answers support's
 * usual questions (which build, which network, which wallet, what failed)
 * without asking the user to go and find each one.
 *
 * What goes into the bundle is decided in `src/lib/diagnostics.ts` from an
 * allowlist — no address, key, patient material, voucher id or amount is
 * an input to it. The bundle is shown in full before it is copied, so the
 * user can see exactly what they are about to send, and nothing is sent by
 * this page: copying puts it on the user's own clipboard and nowhere else.
 */

const noopSubscribe = () => () => {};

type WalletSummary = { connected: boolean; type: string | null };

function collectBundle(
  now: Date,
  wallet: WalletSummary,
  lowBandwidth: boolean,
  locale: string,
): SupportBundle {
  let standalone = false;
  try {
    standalone = window.matchMedia('(display-mode: standalone)').matches;
  } catch {
    // matchMedia unavailable: a browser tab.
  }
  return buildSupportBundle({
    now,
    app: {
      version: process.env.APP_VERSION,
      commit: process.env.APP_COMMIT,
    },
    network: {
      name: config.network,
      passphrase: config.networkPassphrase,
      apiUrl: config.apiUrl,
      rpcUrl: config.rpcUrl,
    },
    wallet,
    flags,
    environment: {
      locale,
      language: navigator.language,
      online: navigator.onLine,
      standalone,
      lowBandwidth,
      serviceWorker: Boolean(navigator.serviceWorker?.controller),
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      userAgent: navigator.userAgent,
    },
    recentErrors: readClientErrors(),
  });
}

/** Clipboard API first; a selected textarea for browsers without it. */
async function copyText(text: string, fallback: HTMLTextAreaElement | null) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!fallback) return false;
    fallback.focus();
    fallback.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  }
}

export default function DiagnosticsPage() {
  const { t, locale } = useLocaleContext();
  const { address, walletName } = useWallet();
  const lowBandwidth = useLowBandwidth();
  const now = useNow();
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const [errorsVersion, setErrorsVersion] = useState(0);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>(
    'idle',
  );
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  const wallet = useMemo<WalletSummary>(
    () => ({ connected: Boolean(address), type: walletName }),
    [address, walletName],
  );

  // Built only in the browser: it reads navigator and this tab's storage.
  const preview = useMemo(() => {
    if (!hydrated) return null;
    // `errorsVersion` re-reads the error log after it is cleared.
    void errorsVersion;
    return collectBundle(new Date(now), wallet, lowBandwidth, locale);
  }, [hydrated, now, wallet, lowBandwidth, locale, errorsVersion]);

  const previewText = preview ? formatSupportBundle(preview) : '';

  async function copy() {
    // Stamped at the moment of copying, not when the page opened.
    const text = formatSupportBundle(
      collectBundle(new Date(), wallet, lowBandwidth, locale),
    );
    const ok = await copyText(text, boxRef.current);
    setCopyState(ok ? 'copied' : 'failed');
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setCopyState('idle'), 4000);
  }

  function clearErrors() {
    clearClientErrors();
    setErrorsVersion((v) => v + 1);
  }

  const errorCount = preview?.recentErrors.length ?? 0;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          {t('diagnostics.title')}
        </h1>
        <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
          {t('diagnostics.subtitle')}
        </p>
      </div>

      <Card className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => void copy()} disabled={!hydrated}>
            {t('diagnostics.copy')}
          </Button>
          {errorCount > 0 && (
            <Button variant="ghost" onClick={clearErrors}>
              {t('diagnostics.clearErrors')}
            </Button>
          )}
          <span className="text-sm text-[var(--color-ink-soft)]">
            {t('diagnostics.recentErrors', { count: errorCount })}
          </span>
        </div>

        <p role="status" aria-live="polite" className="text-sm font-medium">
          {copyState === 'copied'
            ? t('diagnostics.copied')
            : copyState === 'failed'
              ? t('diagnostics.copyFailed')
              : ''}
        </p>

        <label className="block space-y-1.5">
          <span className="text-sm font-medium">
            {t('diagnostics.bundleLabel')}
          </span>
          <textarea
            ref={boxRef}
            readOnly
            value={previewText}
            rows={18}
            spellCheck={false}
            className="mono block w-full resize-y rounded-lg border border-[var(--color-line)] bg-[var(--color-canvas)] p-3 text-xs leading-relaxed"
          />
        </label>
      </Card>

      <section aria-labelledby="diagnostics-included" className="space-y-2">
        <h2 id="diagnostics-included" className="text-base font-semibold">
          {t('diagnostics.includedTitle')}
        </h2>
        <p className="text-sm text-[var(--color-ink-soft)]">
          {t('diagnostics.included')}
        </p>
      </section>

      <section aria-labelledby="diagnostics-excluded" className="space-y-2">
        <h2 id="diagnostics-excluded" className="text-base font-semibold">
          {t('diagnostics.excludedTitle')}
        </h2>
        <p className="text-sm text-[var(--color-ink-soft)]">
          {t('diagnostics.excluded')}
        </p>
      </section>

      <p className="text-sm">
        <Link
          href="/status"
          className="font-medium text-[var(--color-brand)] underline underline-offset-2 hover:opacity-80"
        >
          {t('diagnostics.statusLink')}
        </Link>
      </p>
    </div>
  );
}
