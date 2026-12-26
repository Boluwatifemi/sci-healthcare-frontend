import type { Voucher } from './api';

export type DisputePriority = 'high' | 'normal' | 'low';
export type DisputePriorities = Record<string, DisputePriority>;

const PRIORITY_RANK: Record<DisputePriority, number> = {
  high: 0,
  normal: 1,
  low: 2,
};

export function defaultDisputePriority(
  reason: number | null | undefined,
): DisputePriority {
  if (reason === 1) return 'high';
  if (reason === 4) return 'low';
  return 'normal';
}

export function filterAndSortDisputes(
  vouchers: Voucher[],
  query: string,
  priorities: DisputePriorities = {},
): Voucher[] {
  const term = query.trim().toLocaleLowerCase();
  return vouchers
    .filter((voucher) => {
      if (!term) return true;
      return [
        voucher.id,
        voucher.provider.name,
        voucher.provider.country,
        String(voucher.disputeReason ?? ''),
      ].some((value) => value.toLocaleLowerCase().includes(term));
    })
    .sort((a, b) => {
      const priorityA =
        priorities[a.id] ?? defaultDisputePriority(a.disputeReason);
      const priorityB =
        priorities[b.id] ?? defaultDisputePriority(b.disputeReason);
      return PRIORITY_RANK[priorityA] - PRIORITY_RANK[priorityB];
    });
}
