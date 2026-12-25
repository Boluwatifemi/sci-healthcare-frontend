'use client';

import { useMemo } from 'react';

import { buildInbox, inboxCount, type Inbox } from '../inbox';
import { useIsAttester, useProviderVouchers, useVouchers } from './useData';
import { useNow } from './useNow';

/** One page per status is plenty for an inbox; each role page lists the rest. */
const PAGE = 100;

/**
 * Everything awaiting the connected wallet, across roles (#495).
 *
 * Reuses the queries the role pages already make, so the SWR cache is shared
 * with them: opening the inbox after /my, /clinic or /attest costs nothing,
 * and an action taken on one page updates the others. Funder vouchers are
 * fetched per open status, one query each, because a terminal voucher
 * (settled, refunded) can never need its funder again; the clinic's list is
 * the full history the clinic desk already walks; the attester queue is the
 * one the attest page shows, fetched only for allowlisted wallets.
 */
export function useInbox(address: string | null | undefined): {
  inbox: Inbox;
  count: number;
  isLoading: boolean;
  error: string | null;
  isAttester: boolean | null;
} {
  const funderFunded = useVouchers(
    address ? { funder: address, status: 'Funded', limit: PAGE } : null,
  );
  const funderClaimed = useVouchers(
    address ? { funder: address, status: 'Claimed', limit: PAGE } : null,
  );
  const funderAttested = useVouchers(
    address ? { funder: address, status: 'Attested', limit: PAGE } : null,
  );
  const received = useProviderVouchers(address);
  const { isAttester, isLoading: attesterLoading } = useIsAttester(address);
  const claimed = useVouchers(
    address && isAttester ? { status: 'Claimed', limit: PAGE } : null,
  );
  const nowMs = useNow();

  const funded = useMemo(
    () => [
      ...funderFunded.vouchers,
      ...funderClaimed.vouchers,
      ...funderAttested.vouchers,
    ],
    [funderFunded.vouchers, funderClaimed.vouchers, funderAttested.vouchers],
  );

  const inbox = useMemo(
    () =>
      buildInbox({
        wallet: address ?? '',
        funded,
        received: received.vouchers,
        claimed: claimed.vouchers,
        isAttester: Boolean(isAttester),
        // useNow is 0 only during server rendering, when SWR has no data yet.
        nowMs,
      }),
    [address, funded, received.vouchers, claimed.vouchers, isAttester, nowMs],
  );

  const sources = [
    funderFunded,
    funderClaimed,
    funderAttested,
    received,
    claimed,
  ];
  return {
    inbox,
    count: inboxCount(inbox),
    isLoading:
      Boolean(address) && (sources.some((s) => s.isLoading) || attesterLoading),
    error: sources.find((s) => s.error)?.error ?? null,
    isAttester,
  };
}
