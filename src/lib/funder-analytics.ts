import type { Voucher } from './api';

export type FunderPeriod = 30 | 90 | 365;

export type FundingTrendPoint = {
  week: string;
  count: number;
  amount: bigint;
};

export type CountryActivity = {
  country: string;
  count: number;
  amount: bigint;
};

export type FunderAnalyticsSummary = {
  fundedCount: number;
  settledCount: number;
  redemptionRate: number;
  totalAmount: bigint;
  trend: FundingTrendPoint[];
  countries: CountryActivity[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Aggregates only public voucher fields; beneficiary references are ignored. */
export function summarizeFunderAnalytics(
  vouchers: Voucher[],
  days: FunderPeriod,
  now = Date.now(),
): FunderAnalyticsSummary {
  const start = now - days * DAY_MS;
  const inPeriod = vouchers.filter((voucher) => {
    const createdAt = new Date(voucher.createdAt).getTime();
    return Number.isFinite(createdAt) && createdAt >= start && createdAt <= now;
  });

  const weeks = new Map<string, FundingTrendPoint>();
  const countries = new Map<string, CountryActivity>();
  let totalAmount = 0n;
  let settledCount = 0;

  for (const voucher of inPeriod) {
    const week = weekStart(new Date(voucher.createdAt));
    const amount = BigInt(voucher.amount);
    const trend = weeks.get(week) ?? { week, count: 0, amount: 0n };
    trend.count += 1;
    trend.amount += amount;
    weeks.set(week, trend);

    const country = voucher.provider.country || 'Unknown';
    const activity = countries.get(country) ?? {
      country,
      count: 0,
      amount: 0n,
    };
    activity.count += 1;
    activity.amount += amount;
    countries.set(country, activity);

    totalAmount += amount;
    if (voucher.status === 'Settled') settledCount += 1;
  }

  return {
    fundedCount: inPeriod.length,
    settledCount,
    redemptionRate:
      inPeriod.length === 0 ? 0 : (settledCount / inPeriod.length) * 100,
    totalAmount,
    trend: [...weeks.values()].sort((a, b) => a.week.localeCompare(b.week)),
    countries: [...countries.values()].sort(
      (a, b) => b.count - a.count || a.country.localeCompare(b.country),
    ),
  };
}

function weekStart(date: Date): string {
  const start = new Date(date);
  start.setUTCHours(0, 0, 0, 0);
  const daysSinceMonday = (start.getUTCDay() + 6) % 7;
  start.setUTCDate(start.getUTCDate() - daysSinceMonday);
  return start.toISOString().slice(0, 10);
}
