import { formatUsdc } from '@/lib/amounts';
import type { summariseDailyEarnings } from '@/lib/clinic-earnings';
import { Button } from '@/components/ui';

export interface ClinicDailySummarySectionProps {
  dailyEarnings: ReturnType<typeof summariseDailyEarnings> | null;
  earningsLoading: boolean;
  receiptsLoading: boolean;
  earningsError?: unknown;
  receiptsError?: unknown;
  now: number;
  /** Null until the browser's zone is known, so the server never guesses. */
  timeZone: string | null;
  locale: string;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** Today's counts for the front desk, printable on one page (#433). */
export function ClinicDailySummarySection({
  dailyEarnings,
  earningsLoading,
  receiptsLoading,
  earningsError,
  receiptsError,
  now,
  timeZone,
  locale,
  t,
}: ClinicDailySummarySectionProps) {
  return (
    <section
      aria-labelledby="clinic-daily-summary"
      className="clinic-daily-summary space-y-4 rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-line)] pb-4">
        <div>
          <h2 id="clinic-daily-summary" className="text-lg font-semibold">
            {t('clinic.dailySummary')}
          </h2>
          <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
            {t('clinic.dailySummaryNote')}
          </p>
          <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
            {t('clinic.dailyTimeZone', { timeZone: timeZone ?? '—' })}
          </p>
        </div>
        <Button
          variant="ghost"
          onClick={() => window.print()}
          disabled={!dailyEarnings || receiptsLoading || earningsLoading}
          className="print:hidden"
        >
          {t('clinic.dailyPrint')}
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 print:grid-cols-2">
        {[
          ['dailyClaimed', dailyEarnings?.claimedCount],
          ['dailyAttested', dailyEarnings?.attestedCount],
          ['dailySettled', dailyEarnings?.settledCount],
          [
            'dailyReceived',
            dailyEarnings
              ? `$${formatUsdc(dailyEarnings.netReceived, locale)}`
              : undefined,
          ],
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-xl border border-[var(--color-line)] p-4 print:break-inside-avoid"
          >
            <div className="text-xs tracking-wide text-[var(--color-ink-soft)] uppercase">
              {t(`clinic.${label}`)}
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums">
              {earningsLoading || receiptsLoading || !timeZone
                ? '—'
                : earningsError || receiptsError
                  ? '—'
                  : value}
            </div>
          </div>
        ))}
      </div>
      {Boolean(earningsError || receiptsError) && (
        <p className="text-sm text-[var(--color-ink-soft)]">
          {t('clinic.earningsUnavailable')}
        </p>
      )}
      {timeZone && (
        <p className="text-xs text-[var(--color-ink-soft)]">
          {new Intl.DateTimeFormat(
            locale === 'fr' ? 'fr-FR' : locale === 'sw' ? 'sw-KE' : 'en-GB',
            { dateStyle: 'long', timeZone },
          ).format(new Date(now))}
        </p>
      )}
    </section>
  );
}
