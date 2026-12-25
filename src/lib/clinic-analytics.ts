/**
 * Clinic desk analytics (#579).
 *
 * Pure functions over the clinic's vouchers and receipts. The desk already
 * loads both for earnings, so the analytics tab reuses that data instead of
 * introducing a new API call. All buckets use UTC so a clinic's numbers do
 * not shift with the browser's time zone.
 */

import type { Receipt, Voucher } from './api';

export type FlowPoint = {
  /** UTC day, `YYYY-MM-DD`. */
  date: string;
  funded: number;
  claimed: number;
  settled: number;
};

export type HourBucket = {
  /** UTC hour, 0-23. */
  hour: number;
  count: number;
};

export type AnalyticsStage = 'fundedToClaimed' | 'claimedToAttested' | 'attestedToSettled';

export type StageAverages = Record<AnalyticsStage, number | null>;

export type Bottleneck = {
  stage: AnalyticsStage;
  averageMinutes: number;
  sampleSize: number;
  /** Share of the total average time across stages, 0-1. */
  share: number;
};

export type ClinicAnalytics = {
  totalVouchers: number;
  flow: FlowPoint[];
  peakHours: HourBucket[];
  peakHour: number | null;
  averageServiceMinutes: number | null;
  stages: StageAverages;
  bottleneck: Bottleneck | null;
  stalledCount: number;
};

export const DEFAULT_FLOW_DAYS = 14;
/** A voucher claimed but not attested after this long is flagged as stalled. */
export const STALLED_SERVICE_HOURS = 24;
/** A voucher attested but not settled after this long is flagged as stalled. */
export const STALLED_PAYOUT_HOURS = 72;

function time(value: string | Date | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function minutesBetween(from: number | null, to: number | null): number | null {
  if (from === null || to === null || to < from) return null;
  return (to - from) / 60_000;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function buildFlowSeries(
  vouchers: readonly Voucher[],
  receipts: readonly Receipt[],
  now: number | Date = Date.now(),
  days = DEFAULT_FLOW_DAYS,
): FlowPoint[] {
  const nowMs = now instanceof Date ? now.getTime() : now;
  const dayCount = Math.max(1, Math.floor(days));
  const settledAtByVoucher = new Map<string, number>();
  for (const receipt of receipts) {
    const settled = time(receipt.settledAt);
    if (settled !== null) settledAtByVoucher.set(receipt.voucherId, settled);
  }

  const points: FlowPoint[] = [];
  const indexByDay = new Map<string, number>();
  for (let offset = dayCount - 1; offset >= 0; offset--) {
    const dayMs = nowMs - offset * 86_400_000;
    const date = utcDay(dayMs);
    indexByDay.set(date, points.length);
    points.push({ date, funded: 0, claimed: 0, settled: 0 });
  }
  const startDay = points[0]?.date;
  const endDay = points[points.length - 1]?.date;
  if (!startDay || !endDay) return points;

  const bump = (ms: number | null, field: 'funded' | 'claimed' | 'settled') => {
    if (ms === null) return;
    const day = utcDay(ms);
    if (day < startDay || day > endDay) return;
    const index = indexByDay.get(day);
    if (index === undefined) return;
    points[index]![field] += 1;
  };

  for (const voucher of vouchers) {
    bump(time(voucher.createdAt), 'funded');
    bump(time(voucher.claimedAt), 'claimed');
    bump(settledAtByVoucher.get(voucher.id) ?? null, 'settled');
  }

  return points;
}

/** Patient arrivals by UTC hour, based on when the clinic claimed each voucher. */
export function buildPeakHours(vouchers: readonly Voucher[]): HourBucket[] {
  const buckets: HourBucket[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    count: 0,
  }));
  for (const voucher of vouchers) {
    const claimed = time(voucher.claimedAt);
    if (claimed === null) continue;
    const hour = new Date(claimed).getUTCHours();
    buckets[hour]!.count += 1;
  }
  return buckets;
}

export function peakHourOf(buckets: readonly HourBucket[]): number | null {
  let best: HourBucket | null = null;
  for (const bucket of buckets) {
    if (bucket.count === 0) continue;
    if (!best || bucket.count > best.count) best = bucket;
  }
  return best ? best.hour : null;
}

export function computeClinicAnalytics(
  vouchers: readonly Voucher[],
  receipts: readonly Receipt[],
  now: number | Date = Date.now(),
  days = DEFAULT_FLOW_DAYS,
): ClinicAnalytics {
  const receiptByVoucher = new Map<string, Receipt>();
  for (const receipt of receipts) receiptByVoucher.set(receipt.voucherId, receipt);

  const waitSamples: number[] = [];
  const serviceSamples: number[] = [];
  const payoutSamples: number[] = [];
  let stalledCount = 0;
  const nowMs = now instanceof Date ? now.getTime() : now;

  for (const voucher of vouchers) {
    const created = time(voucher.createdAt);
    const claimed = time(voucher.claimedAt);
    const attested = time(voucher.attestedAt);
    const receipt = receiptByVoucher.get(voucher.id);
    const settled = time(receipt?.settledAt);

    const wait = minutesBetween(created, claimed);
    if (wait !== null) waitSamples.push(wait);
    const service = minutesBetween(claimed, attested);
    if (service !== null) serviceSamples.push(service);
    const payout = minutesBetween(attested, settled);
    if (payout !== null) payoutSamples.push(payout);

    if (claimed !== null && attested === null) {
      if ((nowMs - claimed) / 3_600_000 > STALLED_SERVICE_HOURS) stalledCount += 1;
    } else if (attested !== null && settled === null) {
      if ((nowMs - attested) / 3_600_000 > STALLED_PAYOUT_HOURS) stalledCount += 1;
    }
  }

  const stages: StageAverages = {
    fundedToClaimed: average(waitSamples),
    claimedToAttested: average(serviceSamples),
    attestedToSettled: average(payoutSamples),
  };

  const candidates: Array<{
    stage: AnalyticsStage;
    averageMinutes: number;
    sampleSize: number;
  }> = [];
  if (stages.fundedToClaimed !== null)
    candidates.push({ stage: 'fundedToClaimed', averageMinutes: stages.fundedToClaimed, sampleSize: waitSamples.length });
  if (stages.claimedToAttested !== null)
    candidates.push({ stage: 'claimedToAttested', averageMinutes: stages.claimedToAttested, sampleSize: serviceSamples.length });
  if (stages.attestedToSettled !== null)
    candidates.push({ stage: 'attestedToSettled', averageMinutes: stages.attestedToSettled, sampleSize: payoutSamples.length });

  let bottleneck: Bottleneck | null = null;
  if (candidates.length > 0) {
    const slowest = candidates.reduce((best, current) =>
      current.averageMinutes > best.averageMinutes ? current : best,
    );
    const total = candidates.reduce((sum, item) => sum + item.averageMinutes, 0);
    bottleneck = {
      stage: slowest.stage,
      averageMinutes: round1(slowest.averageMinutes),
      sampleSize: slowest.sampleSize,
      share: total > 0 ? Math.round((slowest.averageMinutes / total) * 100) / 100 : 0,
    };
  }

  const peakHours = buildPeakHours(vouchers);

  return {
    totalVouchers: vouchers.length,
    flow: buildFlowSeries(vouchers, receipts, now, days),
    peakHours,
    peakHour: peakHourOf(peakHours),
    averageServiceMinutes:
      stages.claimedToAttested === null ? null : round1(stages.claimedToAttested),
    stages: {
      fundedToClaimed:
        stages.fundedToClaimed === null ? null : round1(stages.fundedToClaimed),
      claimedToAttested:
        stages.claimedToAttested === null ? null : round1(stages.claimedToAttested),
      attestedToSettled:
        stages.attestedToSettled === null ? null : round1(stages.attestedToSettled),
    },
    bottleneck,
    stalledCount,
  };
}

/** Formats a minute count as "2h 15m" / "45m" / "—". */
export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
  if (minutes < 1) return '<1m';
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}
