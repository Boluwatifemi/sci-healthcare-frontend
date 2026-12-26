'use client';

import { useMemo, useState } from 'react';
import useSWR from 'swr';

import { Skeleton } from '@/components/Skeleton';
import { Alert, Card, Empty } from '@/components/ui';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { api } from '@/lib/api';
import { formatCount, formatUsdc } from '@/lib/amounts';
import {
  summarizeFunderAnalytics,
  type FunderPeriod,
} from '@/lib/funder-analytics';

const PERIODS: readonly FunderPeriod[] = [30, 90, 365];

export function FunderAnalytics({ address }: { address: string }) {
  const { locale } = useLocaleContext();
  const [days, setDays] = useState<FunderPeriod>(30);
  const { data: vouchers, error, isLoading } = useSWR(
    ['funder-analytics', address],
    () => api.funderVouchers(address),
  );
  const summary = useMemo(
    () => (vouchers ? summarizeFunderAnalytics(vouchers, days) : null),
    [vouchers, days],
  );

  return (
    <section aria-labelledby="funder-analytics-title" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="funder-analytics-title" className="text-lg font-semibold">
            Your voucher impact
          </h2>
          <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
            Funding and settlement activity for vouchers you funded.
          </p>
        </div>
        <div className="flex gap-1 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] p-1">
          {PERIODS.map((period) => (
            <button
              key={period}
              type="button"
              aria-pressed={days === period}
              onClick={() => setDays(period)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                days === period
                  ? 'bg-[var(--color-brand)] text-[var(--color-brand-text)]'
                  : 'text-[var(--color-ink-soft)]'
              }`}
            >
              {period === 365 ? '1 year' : `${period} days`}
            </button>
          ))}
        </div>
      </div>

      {error && <Alert>Unable to load your analytics: {String(error)}</Alert>}
      {isLoading && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      )}
      {!isLoading && summary && summary.fundedCount === 0 && (
        <Empty>No vouchers were funded during this period.</Empty>
      )}
      {summary && summary.fundedCount > 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Metric
              label="Funded vouchers"
              value={formatCount(summary.fundedCount, locale)}
            />
            <Metric
              label="Settled vouchers"
              value={formatCount(summary.settledCount, locale)}
            />
            <Metric
              label="Redemption rate"
              value={`${summary.redemptionRate.toFixed(1)}%`}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="space-y-3 p-4">
              <h3 className="font-medium">Weekly funding trend</h3>
              <p className="text-xs text-[var(--color-ink-soft)]">
                Total funded: ${formatUsdc(summary.totalAmount, locale)}
              </p>
              <FundingChart points={summary.trend} locale={locale} />
            </Card>
            <Card className="space-y-3 p-4">
              <h3 className="font-medium">By provider country</h3>
              <ul className="space-y-3">
                {summary.countries.map((country) => {
                  const percentage =
                    (country.count / summary.fundedCount) * 100;
                  return (
                    <li key={country.country}>
                      <div className="flex justify-between gap-2 text-sm">
                        <span>{country.country}</span>
                        <span className="mono">
                          {formatCount(country.count, locale)} · $
                          {formatUsdc(country.amount, locale)}
                        </span>
                      </div>
                      <div
                        className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--color-line)]"
                        aria-hidden="true"
                      >
                        <div
                          className="h-full rounded-full bg-[var(--color-brand)]"
                          style={{ width: `${percentage}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>
        </>
      )}
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <Card className="p-4">
      <div className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
        {label}
      </div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
    </Card>
  );
}

function FundingChart({
  points,
  locale,
}: {
  points: Array<{ week: string; count: number; amount: bigint }>;
  locale: string;
}) {
  const maxAmount = points.reduce(
    (max, point) => (point.amount > max ? point.amount : max),
    1n,
  );
  return (
    <div className="overflow-x-auto">
      <svg
        role="img"
        aria-label="Weekly amount funded in USDC"
        viewBox={`0 0 ${Math.max(points.length * 38, 300)} 180`}
        className="h-44 min-w-[300px] w-full"
      >
        <desc>
          Weekly count and amount of vouchers funded during the selected period.
        </desc>
        {points.map((point, index) => {
          const height = Number((point.amount * 110n) / maxAmount);
          const x = 20 + index * 38;
          return (
            <g key={point.week}>
              <rect
                x={x}
                y={130 - height}
                width="24"
                height={Math.max(height, 2)}
                rx="3"
                fill="var(--color-brand)"
              >
                <title>
                  {point.week}: {point.count} vouchers, $
                  {formatUsdc(point.amount, locale)}
                </title>
              </rect>
              <text
                x={x + 12}
                y="150"
                textAnchor="middle"
                fontSize="8"
                fill="currentColor"
              >
                {point.week.slice(5)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
