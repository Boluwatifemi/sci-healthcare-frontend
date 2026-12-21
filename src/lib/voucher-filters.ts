import type { Voucher, VoucherStatus } from './api';
import { toBaseUnits } from './amounts';

/**
 * Client-side view state for the funder's voucher list.
 *
 * The `/my` page keeps these choices in the URL (`?status=…&clinic=…&sort=…`)
 * so a filtered view survives a reload and can be shared. Parsing and
 * sorting are pure functions here so the page stays about rendering.
 */

/** Lifecycle order: the filter lists statuses in the order they happen. */
export const VOUCHER_STATUSES: readonly VoucherStatus[] = [
  'Funded',
  'Claimed',
  'Attested',
  'Settled',
  'Disputed',
  'Refunded',
];

export type VoucherSort =
  'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc';

export const DEFAULT_SORT: VoucherSort = 'date-desc';

export const SORT_LABELS: Record<VoucherSort, string> = {
  'date-desc': 'Newest first',
  'date-asc': 'Oldest first',
  'amount-desc': 'Highest amount',
  'amount-asc': 'Lowest amount',
};

const SORTS = Object.keys(SORT_LABELS) as VoucherSort[];

/** An unknown or absent `status` means "all statuses". */
export function parseStatus(raw: string | null): VoucherStatus | null {
  return VOUCHER_STATUSES.find((s) => s === raw) ?? null;
}

/** An unknown or absent `sort` falls back to the default order. */
export function parseSort(raw: string | null): VoucherSort {
  return SORTS.find((s) => s === raw) ?? DEFAULT_SORT;
}

export type ClinicOption = { address: string; name: string };

/** The distinct clinics among these vouchers, by name, then address. */
export function clinicOptions(vouchers: Voucher[]): ClinicOption[] {
  const byAddress = new Map<string, string>();
  for (const v of vouchers) {
    if (!byAddress.has(v.provider.address)) {
      byAddress.set(v.provider.address, v.provider.name);
    }
  }
  return [...byAddress]
    .map(([address, name]) => ({ address, name }))
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) || a.address.localeCompare(b.address),
    );
}

export type VoucherFilters = {
  status: VoucherStatus | null;
  /** Provider address, or null for every clinic. */
  clinic: string | null;
  /** Typed voucher number; empty for every voucher. */
  search?: string;
  fromDate?: string;
  toDate?: string;
  minAmount?: string;
  maxAmount?: string;
  serviceCode?: number | null;
};

export function filterVouchers(
  vouchers: Voucher[],
  {
    status,
    clinic,
    search = '',
    fromDate,
    toDate,
    minAmount,
    maxAmount,
    serviceCode,
  }: VoucherFilters,
): Voucher[] {
  return vouchers.filter(
    (v) =>
      (!status || v.status === status) &&
      (!clinic || v.provider.address === clinic) &&
      matchesVoucherNumber(v, search) &&
      matchesDateRange(v, fromDate, toDate) &&
      matchesAmountRange(v, minAmount, maxAmount) &&
      (serviceCode == null || v.serviceCode === serviceCode),
  );
}

/** Distinct service choices for the voucher rows currently available. */
export function serviceOptions(
  vouchers: Voucher[],
): Array<{ code: number; label: string }> {
  const labels = new Map<number, string>();
  for (const voucher of vouchers) {
    if (!labels.has(voucher.serviceCode)) {
      labels.set(
        voucher.serviceCode,
        voucher.serviceLabel || `Service ${voucher.serviceCode}`,
      );
    }
  }
  return [...labels]
    .map(([code, label]) => ({ code, label }))
    .sort((a, b) => a.label.localeCompare(b.label) || a.code - b.code);
}

function matchesDateRange(
  voucher: Voucher,
  fromDate?: string,
  toDate?: string,
): boolean {
  if (!fromDate && !toDate) return true;
  const createdAt = new Date(voucher.createdAt).getTime();
  if (!Number.isFinite(createdAt)) return false;
  const from = fromDate ? Date.parse(`${fromDate}T00:00:00.000Z`) : null;
  const through = toDate
    ? Date.parse(`${toDate}T23:59:59.999Z`)
    : null;
  return (
    (from === null || !Number.isFinite(from) || createdAt >= from) &&
    (through === null ||
      !Number.isFinite(through) ||
      createdAt <= through)
  );
}

function matchesAmountRange(
  voucher: Voucher,
  minAmount?: string,
  maxAmount?: string,
): boolean {
  try {
    const amount = BigInt(voucher.amount);
    return (
      matchesAmountBound(amount, minAmount, 'min') &&
      matchesAmountBound(amount, maxAmount, 'max')
    );
  } catch {
    return true;
  }
}

function matchesAmountBound(
  amount: bigint,
  raw: string | undefined,
  direction: 'min' | 'max',
): boolean {
  if (!raw?.trim()) return true;
  try {
    const bound = toBaseUnits(raw);
    return direction === 'min' ? amount >= bound : amount <= bound;
  } catch {
    return true;
  }
}

/**
 * Does this voucher's number match what was typed?
 *
 * Clinic staff read the number off the patient's pass, where it is printed
 * with a leading `#`, and may leave a space after it. Both are ignored so
 * `21`, `#21` and `# 21` find voucher 21. Matching is on the start of the
 * id: a typed number is the beginning of the number being looked for, so
 * `1` does not pull in 21 as well.
 */
export function matchesVoucherNumber(v: Voucher, search: string): boolean {
  const query = search.trim().replace(/^#\s*/, '').toLowerCase();
  return !query || v.id.toLowerCase().startsWith(query);
}

/** How many vouchers sit in each status, for the clinic desk's tabs. */
export function statusCounts(
  vouchers: Voucher[],
): Record<VoucherStatus, number> {
  const counts = Object.fromEntries(
    VOUCHER_STATUSES.map((s) => [s, 0]),
  ) as Record<VoucherStatus, number>;
  for (const v of vouchers) counts[v.status] += 1;
  return counts;
}

export function sortVouchers(vouchers: Voucher[], sort: VoucherSort): Voucher[] {
  // A copy: callers pass the SWR-cached array and must not see it reordered.
  const sorted = [...vouchers];
  switch (sort) {
    case 'date-asc':
      sorted.sort((a, b) => compareNumbers(dateOf(a), dateOf(b)));
      break;
    case 'amount-desc':
      sorted.sort(
        (a, b) => -compareAmounts(BigInt(a.amount), BigInt(b.amount)),
      );
      break;
    case 'amount-asc':
      sorted.sort((a, b) => compareAmounts(BigInt(a.amount), BigInt(b.amount)));
      break;
    case 'date-desc':
    default:
      sorted.sort((a, b) => compareNumbers(dateOf(b), dateOf(a)));
      break;
  }
  return sorted;
}

function dateOf(v: Voucher): number {
  // NaN (an unparseable date) sorts as the epoch rather than breaking the order.
  return new Date(v.createdAt).getTime() || 0;
}

function compareNumbers(a: number, b: number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** i128 amounts are decimal strings; comparing them as BigInt keeps precision. */
function compareAmounts(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
