'use client';

import { useId, useMemo } from 'react';

import { DetailLink } from '@/components/DetailLink';
import { useLocaleContext } from '@/i18n/LocaleContext';
import type { Provider } from '@/lib/api';
import { clearRecentFundedClinics, useRecentFundedClinics } from '@/lib/recent-clinics';

/**
 * Quick picks of the clinics this browser funded most recently (#504),
 * shown above the clinic directory where a funder starts a checkout.
 *
 * Only clinics in `providers` (the directory's active list) are offered: a
 * clinic that has since been suspended cannot take a voucher, so picking it
 * would only lead to a refusal. The names come from that same list, so the
 * strip stores addresses alone and never shows a stale name. Renders nothing
 * until the directory has loaded, and nothing for a first-time funder.
 */
export function RecentFundedClinics({ providers }: { providers: readonly Provider[] }) {
  const { t } = useLocaleContext();
  const headingId = useId();
  const recent = useRecentFundedClinics();

  const picks = useMemo(() => {
    const byAddress = new Map(providers.map((p) => [p.address, p]));
    return recent.flatMap((address) => {
      const provider = byAddress.get(address);
      return provider ? [provider] : [];
    });
  }, [providers, recent]);

  if (picks.length === 0) return null;

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} className="text-sm font-medium">
          {t('recentClinics.title')}
        </h3>
        <button
          type="button"
          onClick={clearRecentFundedClinics}
          className="inline-flex max-sm:min-h-11 items-center rounded-md px-2 py-0.5 text-xs font-medium text-[var(--color-ink-soft)] underline-offset-2 hover:text-[var(--color-ink)] hover:underline"
        >
          {t('recentClinics.clear')}
        </button>
      </div>
      <ul className="flex flex-wrap gap-2">
        {picks.map((p) => (
          <li key={p.address}>
            <DetailLink
              detail={{ kind: 'clinic', id: p.address }}
              aria-label={t('recentClinics.fundAgain', { name: p.name })}
              className="inline-flex max-sm:min-h-11 items-center gap-1.5 rounded-full border border-[var(--color-line)] bg-[var(--color-canvas)] px-3 py-1 text-sm font-medium text-[var(--color-ink)] transition hover:border-[var(--color-brand)]"
            >
              <span aria-hidden className="text-[var(--color-brand)]">
                ↻
              </span>
              <span className="max-w-[16rem] truncate">{p.name}</span>
              <span className="text-xs font-normal text-[var(--color-ink-soft)]">{p.country}</span>
            </DetailLink>
          </li>
        ))}
      </ul>
      <p className="text-xs text-[var(--color-ink-soft)]">{t('recentClinics.note')}</p>
    </section>
  );
}
