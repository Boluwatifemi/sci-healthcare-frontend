import { useMemo } from 'react';

import type { Receipt, Voucher } from '@/lib/api';
import {
  buildFlowSeries,
  computeClinicAnalytics,
  formatMinutes,
  type AnalyticsStage,
} from '@/lib/clinic-analytics';
import { Card } from '@/components/ui';

export interface ClinicAnalyticsSectionProps {
  vouchers: Voucher[];
  receipts: Receipt[];
  now: number;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const STAGE_KEYS: Record<AnalyticsStage, string> = {
  fundedToClaimed: 'analytics.stageFundedToClaimed',
  claimedToAttested: 'analytics.stageClaimedToAttested',
  attestedToSettled: 'analytics.stageAttestedToSettled',
};

function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00–${String((hour + 1) % 24).padStart(2, '0')}:00`;
}

export function ClinicAnalyticsSection({
  vouchers,
  receipts,
  now,
  t,
}: ClinicAnalyticsSectionProps) {
  const analytics = useMemo(
    () => computeClinicAnalytics(vouchers, receipts, now),
    [vouchers, receipts, now],
  );
  const flow = useMemo(
    () => buildFlowSeries(vouchers, receipts, now),
    [vouchers, receipts, now],
  );
  const maxFlow = flow.reduce(
    (max, point) => Math.max(max, point.funded, point.claimed, point.settled),
    0,
  );
  const peakRows = analytics.peakHours.filter((bucket) => bucket.count > 0);
  const maxPeak = analytics.peakHours.reduce((max, bucket) => Math.max(max, bucket.count), 0);

  return (
    <section aria-labelledby="clinic-analytics" className="space-y-5">
      <div>
        <h2 id="clinic-analytics" className="text-lg font-semibold">
          {t('analytics.title')}
        </h2>
        <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
          {t('analytics.note')}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
            {t('analytics.visits')}
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">
            {analytics.totalVouchers}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
            {t('analytics.averageService')}
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">
            {analytics.averageServiceMinutes === null
              ? '—'
              : formatMinutes(analytics.averageServiceMinutes)}
          </div>
          <div className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
            {t('analytics.averageServiceNote')}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
            {t('analytics.peakHour')}
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">
            {analytics.peakHour === null ? '—' : `${String(analytics.peakHour).padStart(2, '0')}:00`}
          </div>
          <div className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
            {t('analytics.peakHoursNote')}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
            {t('analytics.bottleneck')}
          </div>
          <div className="mt-1 text-lg font-bold">
            {analytics.bottleneck
              ? t(STAGE_KEYS[analytics.bottleneck.stage])
              : '—'}
          </div>
          {analytics.bottleneck && (
            <div className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
              {t('analytics.bottleneckShare', {
                minutes: formatMinutes(analytics.bottleneck.averageMinutes),
                share: Math.round(analytics.bottleneck.share * 100),
              })}
            </div>
          )}
        </Card>
      </div>

      {analytics.stalledCount > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {t('analytics.stalled', { count: analytics.stalledCount })}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3 p-4">
          <div>
            <h3 className="font-medium">{t('analytics.patientFlow')}</h3>
            <p className="text-xs text-[var(--color-ink-soft)]">
              {t('analytics.patientFlowNote')}
            </p>
          </div>
          {vouchers.length === 0 ? (
            <p className="py-4 text-center text-sm text-[var(--color-ink-soft)]">
              {t('analytics.noData')}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-[var(--color-line)] text-start uppercase text-[var(--color-ink-soft)]">
                  <tr>
                    <th scope="col" className="py-2 text-start font-medium">
                      {t('analytics.date')}
                    </th>
                    <th scope="col" className="py-2 text-end font-medium">
                      {t('analytics.funded')}
                    </th>
                    <th scope="col" className="py-2 text-end font-medium">
                      {t('analytics.claimed')}
                    </th>
                    <th scope="col" className="py-2 text-end font-medium">
                      {t('analytics.settled')}
                    </th>
                    <th scope="col" className="w-24 py-2 text-start font-medium">
                      {t('analytics.flow')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-line)]">
                  {flow.map((point) => (
                    <tr key={point.date}>
                      <td className="py-1.5 font-mono">{point.date.slice(5)}</td>
                      <td className="py-1.5 text-end tabular-nums">{point.funded}</td>
                      <td className="py-1.5 text-end tabular-nums">{point.claimed}</td>
                      <td className="py-1.5 text-end tabular-nums">{point.settled}</td>
                      <td className="py-1.5 ps-2">
                        <span
                          aria-hidden="true"
                          className="block h-1.5 rounded-full bg-[var(--color-brand)]"
                          style={{
                            width: `${maxFlow > 0 ? (point.claimed / maxFlow) * 100 : 0}%`,
                            minWidth: point.claimed > 0 ? '4px' : 0,
                          }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card className="space-y-3 p-4">
            <div>
              <h3 className="font-medium">{t('analytics.peakHours')}</h3>
              <p className="text-xs text-[var(--color-ink-soft)]">
                {t('analytics.peakHoursNote')}
              </p>
            </div>
            {peakRows.length === 0 ? (
              <p className="py-2 text-center text-sm text-[var(--color-ink-soft)]">
                {t('analytics.noData')}
              </p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {peakRows.map((bucket) => (
                  <li key={bucket.hour} className="flex items-center gap-2">
                    <span className="w-24 shrink-0 font-mono">{hourLabel(bucket.hour)}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--color-canvas)]">
                      <span
                        aria-hidden="true"
                        className="block h-full rounded-full bg-[var(--color-brand)]"
                        style={{ width: `${maxPeak > 0 ? (bucket.count / maxPeak) * 100 : 0}%` }}
                      />
                    </span>
                    <span className="w-6 text-end tabular-nums">{bucket.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="space-y-3 p-4">
            <div>
              <h3 className="font-medium">{t('analytics.serviceTimes')}</h3>
              <p className="text-xs text-[var(--color-ink-soft)]">
                {t('analytics.bottleneckNote')}
              </p>
            </div>
            <ul className="divide-y divide-[var(--color-line)] text-sm">
              {(Object.keys(STAGE_KEYS) as AnalyticsStage[]).map((stage) => {
                const value = analytics.stages[stage];
                const isBottleneck = analytics.bottleneck?.stage === stage;
                return (
                  <li key={stage} className="flex items-center justify-between gap-3 py-2">
                    <span className={isBottleneck ? 'font-semibold' : ''}>
                      {t(STAGE_KEYS[stage])}
                      {isBottleneck && (
                        <span className="ms-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                          {t('analytics.bottleneck')}
                        </span>
                      )}
                    </span>
                    <span className="font-mono text-xs tabular-nums">
                      {formatMinutes(value ?? null)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      </div>
    </section>
  );
}
