import type { Voucher } from './api';
import { getStorageItem, setStorageItem, STORAGE_KEYS } from './storage';

export type FunderImpact = {
  voucherCount: number;
  careDelivered: number;
  settledAmount: string;
  refundedAmount: string;
  updatedAt: string;
};

type CacheRecord = {
  address: string;
  impact: FunderImpact;
};

/** The fields of a voucher the impact summary reads. */
export type ImpactVoucher = Pick<Voucher, 'status' | 'amount' | 'disputeOutcome'>;

/** Summarises the complete indexed voucher history for one funder. */
export function summariseFunderImpact(
  vouchers: readonly ImpactVoucher[],
  updatedAt = new Date().toISOString(),
): FunderImpact {
  let settledAmount = 0n;
  let refundedAmount = 0n;
  let careDelivered = 0;

  for (const voucher of vouchers) {
    if (voucher.status === 'Settled') {
      careDelivered += 1;
      settledAmount += BigInt(voucher.amount);
    } else if (
      voucher.status === 'Refunded' ||
      (voucher.status === 'Disputed' &&
        voucher.disputeOutcome === 'Refunded')
    ) {
      refundedAmount += BigInt(voucher.amount);
    }
  }

  return {
    voucherCount: vouchers.length,
    careDelivered,
    settledAmount: settledAmount.toString(),
    refundedAmount: refundedAmount.toString(),
    updatedAt,
  };
}

function isImpact(value: unknown): value is FunderImpact {
  if (!value || typeof value !== 'object') return false;
  const impact = value as Partial<FunderImpact>;
  return (
    typeof impact.voucherCount === 'number' &&
    Number.isSafeInteger(impact.voucherCount) &&
    impact.voucherCount >= 0 &&
    typeof impact.careDelivered === 'number' &&
    Number.isSafeInteger(impact.careDelivered) &&
    impact.careDelivered >= 0 &&
    typeof impact.settledAmount === 'string' &&
    /^\d+$/.test(impact.settledAmount) &&
    typeof impact.refundedAmount === 'string' &&
    /^\d+$/.test(impact.refundedAmount) &&
    typeof impact.updatedAt === 'string' &&
    !Number.isNaN(Date.parse(impact.updatedAt))
  );
}

/** Reads the last persisted dashboard summary for the requested wallet. */
export function readCachedFunderImpact(address: string): FunderImpact | null {
  const raw = getStorageItem(STORAGE_KEYS.FUNDER_IMPACT);
  if (!raw) return null;

  try {
    const record: unknown = JSON.parse(raw);
    if (
      record &&
      typeof record === 'object' &&
      (record as CacheRecord).address === address &&
      isImpact((record as CacheRecord).impact)
    ) {
      return (record as CacheRecord).impact;
    }
  } catch {
    // A corrupt cache is ignored; the live request will repopulate it.
  }
  return null;
}

/** Persists only aggregate, public voucher facts, never patient data. */
export function cacheFunderImpact(
  address: string,
  impact: FunderImpact,
): boolean {
  return setStorageItem(
    STORAGE_KEYS.FUNDER_IMPACT,
    JSON.stringify({ address, impact } satisfies CacheRecord),
  );
}
