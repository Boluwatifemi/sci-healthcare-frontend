'use client';

import Link from 'next/link';
import { useMemo } from 'react';

import type { Provider, Voucher } from '@/lib/api';
import { toAmountInput } from '@/lib/amounts';
import { recommendVouchers } from '@/lib/recommendations';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { Card } from '@/components/ui';
import { LocalEstimate } from '@/components/LocalEstimate';

/**
 * "Recommended for you" (#584).
 *
 * Suggests clinics and services to fund next using the funder's own voucher
 * history: repeat clinics and services, clinics in countries the funder has
 * already paid in, and clinics they have not funded yet. Each card links to
 * the clinic's fund form with the service preselected.
 */
export function VoucherRecommendations({
  providers,
  vouchers,
}: {
  providers: Provider[];
  vouchers: Voucher[];
}) {
  const { t } = useLocaleContext();
  const recommendations = useMemo(
    () => recommendVouchers(providers, vouchers, 4),
    [providers, vouchers],
  );

  if (recommendations.length === 0) return null;

  return (
    <section
      aria-labelledby="recommendations-heading"
      className="space-y-3"
      data-testid="voucher-recommendations"
    >
      <div>
        <h2 id="recommendations-heading" className="text-xl font-semibold tracking-tight">
          {t('my.recommendations.title')}
        </h2>
        <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
          {t('my.recommendations.note')}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {recommendations.map(({ provider, service, reasons }) => {
          const href = `/clinics/${encodeURIComponent(provider.address)}?service=${service.code}&amount=${encodeURIComponent(toAmountInput(service.price))}`;
          const reasonLabels = reasons.map((reason) => {
            switch (reason) {
              case 'past-clinic':
                return t('my.recommendations.reasonPastClinic');
              case 'past-service':
                return t('my.recommendations.reasonPastService');
              case 'region':
                return t('my.recommendations.reasonRegion');
              default:
                return t('my.recommendations.reasonHighImpact');
            }
          });
          return (
            <Card key={`${provider.address}:${service.code}`} className="flex h-full flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate font-medium">{provider.name}</h3>
                  <p className="text-xs text-[var(--color-ink-soft)]">
                    {service.label} · {provider.country}
                  </p>
                </div>
                <div className="shrink-0 text-end">
                  <div className="mono text-sm font-semibold">
                    ${service.priceDisplay}
                  </div>
                  <LocalEstimate amount={service.price} />
                </div>
              </div>
              <ul className="flex flex-wrap gap-1.5">
                {reasonLabels.map((label) => (
                  <li
                    key={label}
                    className="rounded-full bg-[var(--color-brand-soft)]/40 px-2 py-0.5 text-[11px] text-[var(--color-brand)]"
                  >
                    {label}
                  </li>
                ))}
              </ul>
              <div className="mt-auto">
                <Link
                  href={href}
                  className="inline-flex min-h-9 items-center rounded-lg bg-[var(--color-brand)] px-3 py-1.5 text-sm font-medium text-[var(--color-brand-text)] transition hover:opacity-90"
                >
                  {t('my.recommendations.fund')}
                </Link>
              </div>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
