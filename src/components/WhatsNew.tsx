'use client';

import { useEffect, useSyncExternalStore } from 'react';

import { useLocaleContext } from '@/i18n/LocaleContext';
import { whatsNew } from '@/lib/whats-new';

/**
 * "What's new", shown once after an update (#506).
 *
 * In the page flow rather than floating over it: the update prompt and toasts
 * already use the corner, and on a phone an overlay would cover the button the
 * visitor came for. Not a dialog, for the same reason — nothing here needs an
 * answer. What to show is decided in `src/lib/whats-new.ts`.
 */
export function WhatsNew() {
  const { t } = useLocaleContext();
  const items = useSyncExternalStore(
    whatsNew.subscribe,
    whatsNew.snapshot,
    whatsNew.serverSnapshot,
  );

  useEffect(() => {
    // Read first: marking before the decision is made would hide the panel.
    whatsNew.snapshot();
    whatsNew.markSeen();
  }, []);

  if (items.length === 0) return null;

  return (
    <section
      aria-labelledby="whats-new-title"
      className="mb-6 flex items-start justify-between gap-4 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-4 print:hidden"
    >
      <div className="min-w-0">
        <h2 id="whats-new-title" className="text-sm font-semibold">
          {t('whatsNew.title')}
        </h2>
        <ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-[var(--color-ink-soft)]">
          {items.map((item) => (
            <li key={item}>{t(`whatsNew.items.${item}`)}</li>
          ))}
        </ul>
      </div>
      <button
        type="button"
        onClick={whatsNew.dismiss}
        className="min-h-11 flex-none rounded-md px-3 text-sm font-medium text-[var(--color-brand)] hover:underline"
      >
        {t('whatsNew.dismiss')}
      </button>
    </section>
  );
}
