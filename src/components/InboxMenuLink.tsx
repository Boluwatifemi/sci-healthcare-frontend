'use client';

import Link from 'next/link';

import { useLocaleContext } from '@/i18n/LocaleContext';
import { useInbox } from '@/lib/hooks';
import { useWallet } from '@/lib/wallet';

/**
 * The inbox entry in the wallet menu (#495), with the number of items
 * waiting. Rendered only while the menu is open, so the role queries behind
 * the count run when someone looks, not on every page load.
 */
export function InboxMenuLink({ onNavigate }: { onNavigate?: () => void }) {
  const { address } = useWallet();
  const { t } = useLocaleContext();
  const { count, isLoading } = useInbox(address);

  return (
    <Link
      href="/inbox"
      role="menuitem"
      onClick={() => onNavigate?.()}
      className="flex items-center justify-between rounded-lg px-2 py-1.5 text-xs font-medium text-[var(--color-ink)] transition hover:bg-[var(--color-canvas)] hover:text-[var(--color-brand)]"
    >
      <span>{t('nav.inbox')}</span>
      {!isLoading && count > 0 ? (
        <span className="rounded-full bg-[var(--color-brand)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-brand-text)]">
          {count}
        </span>
      ) : (
        <span aria-hidden="true">&rarr;</span>
      )}
    </Link>
  );
}
