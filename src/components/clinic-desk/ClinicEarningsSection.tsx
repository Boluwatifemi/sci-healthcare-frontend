import type {
  ClinicEarnings,
  ClinicEarningsMonth,
} from '@/lib/clinic-earnings';
import type { ProviderStats } from '@/lib/api';
import { formatUsdc } from '@/lib/amounts';
import { Card, Empty } from '@/components/ui';
import { Skeleton, SkeletonRow } from '@/components/Skeleton';

export interface ClinicEarningsSectionProps {
  clinicStats?: ProviderStats | null;
  earnings: ClinicEarnings;
  earningsReady: boolean;
  earningsLoading: boolean;
  statsError?: unknown;
  earningsError?: unknown;
  months: ClinicEarningsMonth[];
  locale: string;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export function monthLabel(month: string, locale: string): string {
  const [year = 0, monthNumber = 1] = month.split('-').map(Number);
  const tag = locale === 'fr' ? 'fr-FR' : locale === 'sw' ? 'sw-KE' : 'en-GB';
  return new Intl.DateTimeFormat(tag, {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));
}

export function ClinicEarningsSection({
  clinicStats,
  earnings,
  earningsReady,
  earningsLoading,
  statsError,
  earningsError,
  months,
  locale,
  t,
}: ClinicEarningsSectionProps) {
  return (
    <section aria-labelledby="clinic-earnings" className="space-y-5">
      <div>
        <h2 id="clinic-earnings" className="text-lg font-semibold">
          {t('clinic.earnings')}
        </h2>
        <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
          {t('clinic.earningsNote')}
        </p>
      </div>

      {Boolean(statsError || earningsError) && (
        <p className="text-sm text-[var(--color-ink-soft)]">
          {t('clinic.earningsUnavailable')}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <div role="group" aria-label={t('clinic.earningsSettled')}>
          <Card className="h-full p-4">
            <div className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
              {t('clinic.earningsSettled')}
            </div>
            <div className="mt-1 text-2xl font-bold">
              {clinicStats
                ? `$${formatUsdc(clinicStats.settledValue, locale)}`
                : earningsReady
                  ? `$${formatUsdc(earnings.settled, locale)}`
                  : '—'}
            </div>
            <div className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
              {earningsLoading ? (
                <Skeleton className="mt-1 h-3 w-28" />
              ) : (
                t('clinic.earningsSettledDetail', {
                  count: clinicStats?.settledVouchers ?? earnings.settledCount,
                  net: earningsReady
                    ? `$${formatUsdc(earnings.netReceived, locale)}`
                    : '—',
                })
              )}
            </div>
          </Card>
        </div>

        <div role="group" aria-label={t('clinic.earningsPending')}>
          <Card className="h-full p-4">
            <div className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
              {t('clinic.earningsPending')}
            </div>
            <div className="mt-1 text-2xl font-bold">
              {earningsReady ? `$${formatUsdc(earnings.pending, locale)}` : '—'}
            </div>
            <div className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
              {earningsLoading ? (
                <Skeleton className="mt-1 h-3 w-28" />
              ) : earningsReady ? (
                t('clinic.earningsPendingDetail', {
                  count: earnings.pendingCount,
                })
              ) : (
                t('clinic.earningsUnavailable')
              )}
            </div>
          </Card>
        </div>

        <div role="group" aria-label={t('clinic.earningsFees')}>
          <Card className="h-full p-4">
            <div className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
              {t('clinic.earningsFees')}
            </div>
            <div className="mt-1 text-2xl font-bold">
              {earningsReady ? `$${formatUsdc(earnings.fees, locale)}` : '—'}
            </div>
            <div className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
              {t('clinic.earningsFeesDetail')}
            </div>
          </Card>
        </div>
      </div>

      <div className="space-y-3">
        <div>
          <h3 className="text-base font-semibold">
            {t('clinic.earningsMonthly')}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
            {t('clinic.earningsMonthlyNote')}
          </p>
        </div>

        <Card className="p-4">
          {earningsLoading ? (
            <div className="space-y-4 py-2">
              <SkeletonRow />
              <SkeletonRow />
            </div>
          ) : earningsError ? (
            <p className="text-sm text-[var(--color-ink-soft)]">
              {t('clinic.earningsUnavailable')}
            </p>
          ) : months.length === 0 ? (
            <Empty>{t('clinic.earningsEmpty')}</Empty>
          ) : (
            <table className="block w-full text-start text-sm sm:table">
              <caption className="sr-only">
                {t('clinic.earningsMonthly')}
              </caption>
              <thead className="hidden sm:table-header-group">
                <tr className="border-b border-[var(--color-line)] text-xs text-[var(--color-ink-soft)]">
                  <th scope="col" className="pb-2 font-medium">
                    {t('clinic.earningsMonth')}
                  </th>
                  <th scope="col" className="pb-2 text-end font-medium">
                    {t('clinic.earningsSettled')}
                  </th>
                  <th scope="col" className="pb-2 text-end font-medium">
                    {t('clinic.earningsPending')}
                  </th>
                  <th scope="col" className="pb-2 text-end font-medium">
                    {t('clinic.earningsFees')}
                  </th>
                </tr>
              </thead>
              <tbody className="block divide-y divide-[var(--color-line)] sm:table-row-group">
                {months.map((month) => (
                  <tr
                    key={month.month}
                    className="grid grid-cols-3 gap-x-3 gap-y-1 py-3 sm:table-row sm:py-0"
                  >
                    <th
                      scope="row"
                      className="col-span-3 text-start font-medium sm:table-cell sm:py-2.5"
                    >
                      {monthLabel(month.month, locale)}
                    </th>
                    <td className="sm:table-cell sm:py-2.5 sm:text-end">
                      <span className="block text-[10px] tracking-wide text-[var(--color-ink-soft)] uppercase sm:hidden">
                        {t('clinic.earningsSettled')}
                      </span>
                      <span className="mono">
                        ${formatUsdc(month.settled, locale)}
                      </span>
                    </td>
                    <td className="sm:table-cell sm:py-2.5 sm:text-end">
                      <span className="block text-[10px] tracking-wide text-[var(--color-ink-soft)] uppercase sm:hidden">
                        {t('clinic.earningsPending')}
                      </span>
                      <span className="mono">
                        ${formatUsdc(month.pending, locale)}
                      </span>
                    </td>
                    <td className="sm:table-cell sm:py-2.5 sm:text-end">
                      <span className="block text-[10px] tracking-wide text-[var(--color-ink-soft)] uppercase sm:hidden">
                        {t('clinic.earningsFees')}
                      </span>
                      <span className="mono">
                        ${formatUsdc(month.fees, locale)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="block border-t border-[var(--color-line)] font-medium sm:table-footer-group">
                <tr className="grid grid-cols-3 gap-x-3 gap-y-1 pt-3 sm:table-row sm:pt-0">
                  <th
                    scope="row"
                    className="col-span-3 text-start sm:table-cell sm:py-2.5"
                  >
                    {t('clinic.earningsTotal')}
                  </th>
                  <td className="sm:table-cell sm:py-2.5 sm:text-end">
                    <span className="block text-[10px] tracking-wide text-[var(--color-ink-soft)] uppercase sm:hidden">
                      {t('clinic.earningsSettled')}
                    </span>
                    <span className="mono">
                      ${formatUsdc(earnings.settled, locale)}
                    </span>
                  </td>
                  <td className="sm:table-cell sm:py-2.5 sm:text-end">
                    <span className="block text-[10px] tracking-wide text-[var(--color-ink-soft)] uppercase sm:hidden">
                      {t('clinic.earningsPending')}
                    </span>
                    <span className="mono">
                      ${formatUsdc(earnings.pending, locale)}
                    </span>
                  </td>
                  <td className="sm:table-cell sm:py-2.5 sm:text-end">
                    <span className="block text-[10px] tracking-wide text-[var(--color-ink-soft)] uppercase sm:hidden">
                      {t('clinic.earningsFees')}
                    </span>
                    <span className="mono">
                      ${formatUsdc(earnings.fees, locale)}
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </Card>
      </div>
    </section>
  );
}
