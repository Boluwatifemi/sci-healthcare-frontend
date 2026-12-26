'use client';

import { useEffect, useRef, useState } from 'react';

import { useLocaleContext } from '@/i18n/LocaleContext';
import { voucherSummaryText, type VoucherSummaryFields } from '@/lib/voucher-summary';

/**
 * Copies a voucher's details as plain text (#503), next to "Copy link" on
 * the voucher page: for an SMS, a printed note or any chat where a link
 * will not open.
 *
 * The text is built from the narrowed `VoucherSummaryFields`, so the
 * patient reference and the funder never reach the clipboard. As with
 * `CopyValue` (#78), the result is announced through a live region and the
 * button keeps its accessible name, so a screen reader hears what happened.
 */
export function CopyVoucherDetails({ voucher }: { voucher: VoucherSummaryFields }) {
  const { t, locale } = useLocaleContext();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(voucherSummaryText(voucher, locale));
      setState('copied');
    } catch {
      setState('failed');
    } finally {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setState('idle'), 2000);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void copy()}
        title={t('voucherCopy.hint')}
        className="inline-flex items-center gap-1 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 py-0.5 text-xs font-medium text-[var(--color-ink-soft)] transition hover:border-[var(--color-brand)] hover:text-[var(--color-ink)]"
      >
        <svg
          aria-hidden="true"
          className="h-3 w-3"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6M8 13h8M8 17h5" />
        </svg>
        {state === 'copied' ? (
          <span className="text-emerald-700">{t('voucherCopy.copied')}</span>
        ) : (
          <span>{t('voucherCopy.action')}</span>
        )}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {state === 'copied'
          ? t('voucherCopy.copied')
          : state === 'failed'
            ? t('voucherCopy.failed')
            : ''}
      </span>
    </>
  );
}
