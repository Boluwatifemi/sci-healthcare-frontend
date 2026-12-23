'use client';

import Link from 'next/link';

import { useLocaleContext } from '@/i18n/LocaleContext';

export type Crumb = {
  label: string;
  /** Omit on the page you are on: it is shown as text, not a link. */
  href?: string;
};

/**
 * Where you are in the clinic > voucher hierarchy, with a way back up (#552).
 *
 * "Home" is always first. The last crumb is the current page: plain text with
 * `aria-current="page"`, so a screen reader announces it and no link points at
 * the page you are already on. Long labels (a clinic or service name) truncate
 * instead of wrapping the trail onto many lines.
 */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  const { t } = useLocaleContext();
  const trail: Crumb[] = [{ label: t('breadcrumbs.home'), href: '/' }, ...items];

  return (
    <nav aria-label={t('breadcrumbs.label')} className="text-xs text-[var(--color-ink-soft)] print:hidden">
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {trail.map((crumb, i) => {
          const current = i === trail.length - 1;
          return (
            <li key={`${i}-${crumb.label}`} className="flex min-w-0 items-center gap-1.5">
              {i > 0 && <span aria-hidden="true">/</span>}
              {current || !crumb.href ? (
                <span
                  aria-current={current ? 'page' : undefined}
                  className="max-w-[16rem] truncate font-medium text-[var(--color-ink)]"
                >
                  {crumb.label}
                </span>
              ) : (
                <Link href={crumb.href} className="max-w-[16rem] truncate underline-offset-2 hover:text-[var(--color-brand)] hover:underline">
                  {crumb.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
