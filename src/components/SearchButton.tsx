'use client';

import { useLocaleContext } from '@/i18n/LocaleContext';
import { OPEN_SEARCH_EVENT } from '@/lib/global-search';

/**
 * Opens the global search (#513). The dialog lives in the root layout, next
 * to the header rather than inside it, so the two talk through an event.
 */
export function SearchButton() {
  const { t } = useLocaleContext();
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-keyshortcuts="Control+K Meta+K"
      onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT))}
      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--color-line)] px-3 py-1.5 text-xs font-medium text-[var(--color-ink)] transition hover:bg-[var(--color-canvas)] max-sm:h-11 max-sm:w-11 max-sm:px-0"
    >
      <svg
        aria-hidden="true"
        className="h-3.5 w-3.5 max-sm:h-4.5 max-sm:w-4.5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.8-3.8" />
      </svg>
      {/* Icon only on a phone, where the header row is already full. */}
      <span className="max-sm:sr-only">
        {t('components.commandPalette.title')}
      </span>
    </button>
  );
}
