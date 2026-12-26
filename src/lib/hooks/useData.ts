'use client';

import { useEffect, useRef } from 'react';
import useSWR, { mutate as globalMutate, type SWRConfiguration } from 'swr';

import {
  api,
  type AdminDashboard,
  type Attester,
  type BeneficiaryWallet,
  type DailyStats,
  type GovernanceResponse,
  type Provider,
  type ProviderStats,
  type ReadyStatus,
  type Receipt,
  type ReceiptsResponse,
  type ServiceCatalogueItem,
  type ServicesResponse,
  type Stats,
  type VersionInfo,
  type Voucher,
  type VoucherDetail,
  type VoucherEvent,
  type VouchersResponse,
  ApiError,
} from '../api';
import { fetchVoucherFromChain } from '../voucher-chain';
import {
  cacheFunderImpact,
  readCachedFunderImpact,
  summariseFunderImpact,
  type FunderImpact,
} from '../funder-impact';
import { getPresenceSecret } from '../presence-proof';

export type LoadedVoucher = VoucherDetail & { isChainFallback?: boolean };

/**
 * Hook for fetching and caching a single voucher with its receipt (#63).
 * Automatically revalidates on window focus and network reconnect.
 * Falls back to direct chain simulation if the indexer API is unreachable (#314).
 */
export function useVoucher(
  id: string | null | undefined,
  config?: SWRConfiguration<LoadedVoucher>,
) {
  const { data, error, isLoading, isValidating, mutate } =
    useSWR<LoadedVoucher>(
      id ? ['voucher', id] : null,
      async () => {
        try {
          return await api.voucher(id!);
        } catch (err) {
          // Not-found is a 404 missing resource; rethrow rather than fallback
          if (err instanceof ApiError && err.status === 404) {
            throw err;
          }
          try {
            return await fetchVoucherFromChain(id!);
          } catch {
            throw err;
          }
        }
      },
      config,
    );

  return {
    voucher: data ?? null,
    receipt: data?.receipt ?? null,
    isChainFallback: Boolean(data?.isChainFallback),
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * Hook for fetching and caching a voucher's on-chain event log (#18).
 *
 * Each event carries the hash of the transaction that emitted it, so the
 * timeline can link its steps to Stellar Expert. An indexer that predates
 * the endpoint (backend #13) answers 404: the error is not retried and not
 * surfaced — the page renders the same timeline, only without the links.
 */
export function useVoucherEvents(id: string | null | undefined) {
  const { data, error, isLoading, isValidating } = useSWR<VoucherEvent[]>(
    id ? ['voucher-events', id] : null,
    () => api.voucherEvents(id!),
    { shouldRetryOnError: false },
  );

  return {
    events: data ?? [],
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    isLoading,
    isValidating,
  };
}

/**
 * Hook for fetching and caching vouchers matching filter criteria (#63).
 */
export function useVouchers(
  params: {
    funder?: string;
    provider?: string;
    beneficiaryRef?: string;
    status?: string;
    /** Page size; pass 1 when only `total` is used. */
    limit?: number;
    offset?: number;
  } | null,
  config?: SWRConfiguration<VouchersResponse>,
) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    params ? ['vouchers', params] : null,
    () => api.vouchers(params!),
    config,
  );

  return {
    vouchers: data?.vouchers ?? [],
    total: data?.total ?? 0,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/** Complete funder totals, with a persistent local summary for offline visits. */
export function useFunderImpact(address: string | null | undefined) {
  const cached = address ? readCachedFunderImpact(address) : null;
  const hasCached = cached !== null;
  const refreshedAddress = useRef<string | null>(null);
  const { data, error, isLoading, isValidating, mutate } =
    useSWR<FunderImpact>(
      address ? ['funder-impact', address] : null,
      async () => {
        refreshedAddress.current = address!;
        const vouchers = await api.funderVouchers(address!);
        const impact = summariseFunderImpact(vouchers);
        cacheFunderImpact(address!, impact);
        return impact;
      },
      {
        ...(cached ? { fallbackData: cached } : {}),
        revalidateOnMount: true,
        shouldRetryOnError: false,
      },
    );

  useEffect(() => {
    if (!address) {
      refreshedAddress.current = null;
      return;
    }
    if (!hasCached || refreshedAddress.current === address) return;
    refreshedAddress.current = address;
    void mutate();
  }, [address, hasCached, mutate]);

  return {
    impact: data ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * Hook for fetching and caching a provider profile (#63).
 */
export function useProvider(
  address: string | null | undefined,
  config?: SWRConfiguration<Provider>,
) {
  const { data, error, isLoading, isValidating, mutate } = useSWR<Provider>(
    address ? ['provider', address] : null,
    () => api.provider(address!),
    config,
  );

  return {
    provider: data ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * Hook for one clinic's aggregate statistics (backend #10).
 *
 * Powers the earnings cards on the clinic desk. The indexer answers 404 for
 * an address it has never seen registered, which the desk reads as "no
 * earnings yet" rather than an error, so this does not retry on error.
 */
export function useProviderStats(
  address: string | null | undefined,
  config?: SWRConfiguration<ProviderStats>,
) {
  const { data, error, isLoading, isValidating, mutate } =
    useSWR<ProviderStats>(
      address ? ['provider-stats', address] : null,
      () => api.providerStats(address!),
      { shouldRetryOnError: false, ...config },
    );

  return {
    stats: data ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * The voucher contract's own escrow accounting (#295). A simulation read,
 * so it needs no wallet. The SDK is imported lazily to keep it out of the
 * statistics page's initial bundle.
 */
export function useEscrowSummary() {
  const { data, error, isLoading, mutate } = useSWR<[bigint, bigint]>(
    'escrow-summary',
    async () => {
      const { voucher } = await import('../protocol');
      return voucher.escrowSummary();
    },
    { shouldRetryOnError: false },
  );

  return {
    escrow: data ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    isLoading,
    mutate,
  };
}

/**
 * Total open escrow the indexer reports (#295), across every open status.
 */
export function useOpenEscrowTotal() {
  const { data, error, isLoading, mutate } = useSWR<bigint>(
    'open-escrow-total',
    () => api.openEscrowTotal(),
    { shouldRetryOnError: false },
  );

  return {
    indexedOpen: data ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    isLoading,
    mutate,
  };
}

/**
 * Hook for every voucher a clinic has received, across list-route pages.
 *
 * The monthly earnings table is an aggregate over the whole history, so it
 * cannot be built from the first page the incoming-voucher list shows.
 */
export function useProviderVouchers(
  address: string | null | undefined,
  config?: SWRConfiguration<Voucher[]>,
) {
  const { data, error, isLoading, isValidating, mutate } = useSWR<Voucher[]>(
    address ? ['provider-vouchers', address] : null,
    () => api.providerVouchers(address!),
    config,
  );

  return {
    vouchers: data ?? [],
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/** Hook for every receipt paid to a clinic, across receipts-route pages. */
export function useProviderReceipts(
  address: string | null | undefined,
  config?: SWRConfiguration<Receipt[]>,
) {
  const { data, error, isLoading, isValidating, mutate } = useSWR<Receipt[]>(
    address ? ['provider-receipts', address] : null,
    () => api.providerReceipts(address!),
    config,
  );

  return {
    receipts: data ?? [],
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * Hook for fetching and caching provider directory (#63).
 *
 * `null` skips the request, like `useVouchers`: a caller that only needs the
 * directory once something is open (the command palette) must not make every
 * page in the app fetch it.
 */
export function useProviders(
  params?: {
    status?: 'Pending' | 'Active' | 'Suspended';
    country?: string;
    q?: string;
  } | null,
  config?: SWRConfiguration<{ total: number; providers: Provider[] }>,
) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    params === null ? null : ['providers', params ?? {}],
    () => api.providers(params ?? undefined),
    config,
  );

  return {
    providers: data?.providers ?? [],
    total: data?.total ?? 0,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * Hook for fetching and caching global protocol statistics (#63).
 */
export function useStats(config?: SWRConfiguration<Stats>) {
  const { data, error, isLoading, isValidating, mutate } = useSWR<Stats>(
    'stats',
    () => api.stats(),
    config,
  );

  return {
    stats: data ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * Hook for the indexer's readiness check (#168). A degraded answer is data,
 * not an error; `error` is set only when the API cannot be reached at all.
 */
export function useReady(config?: SWRConfiguration<ReadyStatus>) {
  const { data, error, isLoading, isValidating, mutate } = useSWR<ReadyStatus>(
    'ready',
    () => api.ready(),
    config,
  );

  return {
    ready: data ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * Hook for the indexer's build and deployment info (#168).
 */
export function useVersion(config?: SWRConfiguration<VersionInfo>) {
  const { data, error, isLoading, isValidating, mutate } = useSWR<VersionInfo>(
    'version',
    () => api.version(),
    config,
  );

  return {
    version: data ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * Hook for fetching and caching daily time-series protocol statistics (#50).
 */
export function useDailyStats(
  days = 30,
  config?: SWRConfiguration<DailyStats>,
) {
  const { data, error, isLoading, isValidating, mutate } = useSWR<DailyStats>(
    ['dailyStats', days],
    () => api.dailyStats(days),
    config,
  );

  return {
    dailyStats: data ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * Hook for fetching and caching the attester directory (#51).
 */
export function useAttesters(
  params?: { all?: boolean; limit?: number; offset?: number },
  config?: SWRConfiguration<{
    total: number;
    limit: number;
    offset: number;
    attesters: Attester[];
  }>,
) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    ['attesters', params ?? {}],
    () => api.attesters(params),
    config,
  );

  return {
    attesters: data?.attesters ?? [],
    total: data?.total ?? 0,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * Hook for fetching and caching the service catalogue (GET /services).
 */
export function useServices(
  config?: SWRConfiguration<ServicesResponse>,
  /** False skips the request, like `null` for `useProviders`. */
  enabled = true,
) {
  const { data, error, isLoading, isValidating, mutate } =
    useSWR<ServicesResponse>(
      enabled ? 'services' : null,
      () => api.services(),
      config,
    );

  return {
    services: data?.services ?? [],
    total: data?.total ?? 0,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * Hook for fetching and caching a single service's clinic price comparison (GET /services/:code).
 */
export function useService(
  code: number | null | undefined,
  config?: SWRConfiguration<ServiceCatalogueItem>,
) {
  const { data, error, isLoading, isValidating, mutate } =
    useSWR<ServiceCatalogueItem>(
      code ? ['service', code] : null,
      () => api.service(code!),
      config,
    );

  return {
    service: data ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}


/**
 * Hook for fetching and caching receipts for a patient beneficiary ref (#63).
 */
export function useReceipts(
  beneficiaryRef: string | null | undefined,
  config?: SWRConfiguration<ReceiptsResponse>,
) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    beneficiaryRef ? ['receipts', beneficiaryRef] : null,
    () => api.receipts(beneficiaryRef!),
    config,
  );

  return {
    receipts: data?.receipts ?? [],
    total: data?.total ?? 0,
    totalSpendDisplay: data?.totalSpendDisplay ?? '0.00',
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/** Fetch every voucher and receipt in a patient's local-reference wallet. */
export function useBeneficiaryWallet(
  beneficiaryRef: string | null | undefined,
  config?: SWRConfiguration<BeneficiaryWallet>,
) {
  const { data, error, isLoading, isValidating, mutate } =
    useSWR<BeneficiaryWallet>(
      beneficiaryRef ? ['beneficiary-wallet', beneficiaryRef] : null,
      () => api.beneficiaryWallet(beneficiaryRef!),
      config,
    );

  return {
    vouchers: data?.vouchers ?? [],
    receipts: data?.receipts ?? [],
    totalSpendDisplay: data?.totalSpendDisplay ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * Hook for checking if an address is an authorized attester (#63).
 */
export function useIsAttester(address: string | null | undefined) {
  const { data, error, isLoading } = useSWR(
    address ? ['isAttester', address] : null,
    async () => {
      const { registry } = await import('../protocol');
      return registry.isAttester(address!).catch(() => false);
    },
  );

  return {
    isAttester: data ?? null,
    isLoading,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
  };
}

/**
 * Attestations the connected attester may still make today (#292).
 *
 * Read from the voucher contract rather than counted in the browser: the
 * cap is per attester per UTC day, and only the contract knows how many
 * this address has already used.
 */
export function useAttestationsLeft(attester: string | null | undefined) {
  const { data, error, isLoading, mutate } = useSWR<number>(
    attester ? ['attestations-left', attester] : null,
    async () => {
      const { voucher } = await import('../protocol');
      return voucher.attestationsLeft(attester!);
    },
    { shouldRetryOnError: false },
  );

  return {
    left: data ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    isLoading,
    mutate,
  };
}

/** Admin access requires the same wallet to administer both core contracts. */
export function useAdminAccess(address: string | null | undefined) {
  const { data, error, isLoading } = useSWR(
    address ? ['adminAccess', address] : null,
    async () => {
      const { registry, voucher } = await import('../protocol');
      const [registryAdmin, voucherAdmin] = await Promise.all([
        registry.admin(),
        voucher.admin(),
      ]);
      return { registryAdmin, voucherAdmin };
    },
  );

  return {
    isAdmin:
      !!address &&
      data?.registryAdmin === address &&
      data?.voucherAdmin === address,
    isLoading,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
  };
}

/** Admin-only operations and indexer health summary. */
export function useAdminDashboard(
  enabled: boolean,
  config?: SWRConfiguration<AdminDashboard>,
) {
  const { data, error, isLoading, isValidating, mutate } =
    useSWR<AdminDashboard>(
      enabled ? 'admin-dashboard' : null,
      () => api.adminDashboard(),
      { refreshInterval: 30_000, shouldRetryOnError: false, ...config },
    );

  return {
    dashboard: data ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * Hook for fetching and caching the contract governance snapshot (#governance).
 *
 * Returns each contract's current admins, pending nominations, and the full
 * ordered audit trail. The endpoint is read-only and rarely changes, so a
 * longer dedupe interval (30 s) avoids hammering the indexer.
 */
export function useGovernance(config?: SWRConfiguration<GovernanceResponse>) {
  const { data, error, isLoading, isValidating, mutate } = useSWR<GovernanceResponse>(
    'governance',
    () => api.governance(),
    { dedupingInterval: 30_000, ...config },
  );

  return {
    contracts: data?.contracts ?? [],
    updatedAt: data?.updatedAt ?? null,
    error: error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * The registry's standing for a clinic address.
 *
 * `null` skips the read; an unregistered address resolves to the literal
 * 'Unregistered' so the clinic desk can show the registration form.
 */
export function useProviderStanding(address: string | null | undefined) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    address ? ['provider-standing', address] : null,
    async () => {
      const { registry } = await import('../protocol');
      try {
        return (await registry.providerStatus(address!)) ?? ('Unregistered' as const);
      } catch {
        return 'Unregistered' as const;
      }
    },
  );

  return {
    standing: data,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/** Pending clinic applications for the admin console. */
export function useAdminPendingProviders(
  offset: number,
  limit: number,
  enabled: boolean,
) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    enabled ? ['admin-pending-providers', offset, limit] : null,
    () => api.providers({ status: 'Pending', limit, offset }),
  );

  return {
    providers: data?.providers ?? [],
    total: data?.total ?? 0,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/** Disputed vouchers for the admin console. */
export function useAdminDisputedVouchers(
  offset: number,
  limit: number,
  enabled: boolean,
) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    enabled ? ['admin-disputed-vouchers', offset, limit] : null,
    () => api.vouchers({ status: 'Disputed', limit, offset }),
  );

  return {
    vouchers: data?.vouchers ?? [],
    total: data?.total ?? 0,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/** Every attester record for the admin console. */
export function useAdminAttesters(
  offset: number,
  limit: number,
  enabled: boolean,
) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    enabled ? ['admin-attesters', offset, limit] : null,
    () => api.attesters({ all: true, limit, offset }),
  );

  return {
    attesters: data?.attesters ?? [],
    total: data?.total ?? 0,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/** A sponsor's own account and rules on the matching-sponsor desk. */
export function useSponsorAccount(
  address: string | null | undefined,
  enabled: boolean,
) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    enabled && address ? ['sponsor-account', address] : null,
    () =>
      import('../protocol').then(({ sponsor }) => sponsor.account(address!)),
  );

  return {
    account: data ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/** The matching-sponsor desk's aggregate budget summary. */
export function useSponsorBudget(enabled: boolean) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    enabled ? ['sponsor-budget'] : null,
    () =>
      import('../protocol').then(({ sponsor }) => sponsor.budgetSummary()),
  );

  return {
    budget: data ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
    rawError: error,
    isLoading,
    isValidating,
    mutate,
  };
}

/**
 * Which sponsor match, if any, a voucher is on either side of.
 *
 * Both reads are skipped unless the sponsor desk is configured and the
 * voucher id is known.
 */
export function useSponsorMatch(
  voucherId: string | null | undefined,
  enabled: boolean,
) {
  const { data: asOriginal, error: originalError } = useSWR(
    enabled && voucherId ? ['sponsor-match', voucherId] : null,
    () =>
      import('../protocol').then(({ sponsor }) => sponsor.match(voucherId!)),
  );
  const { data: asMatched, error: matchedError } = useSWR(
    enabled && voucherId ? ['sponsor-match-of', voucherId] : null,
    () =>
      import('../protocol').then(({ sponsor }) => sponsor.matchOf(voucherId!)),
  );

  const error = originalError ?? matchedError;
  return {
    asOriginal: asOriginal ?? null,
    asMatched: asMatched ?? null,
    match: asMatched ?? asOriginal ?? null,
    error:
      error instanceof Error ? error.message : error ? String(error) : null,
  };
}

/** The presence secret saved by this browser when it funded the voucher. */
export function usePresenceSecret(voucherId: string | null | undefined) {
  const { data, isLoading } = useSWR(
    voucherId ? ['presence-secret', voucherId] : null,
    () => getPresenceSecret(String(voucherId)),
  );

  return { secret: data ?? null, isLoading };
}

/** Invalidate all voucher-related cache entries after a transaction */
export async function invalidateVouchers(voucherId?: string): Promise<void> {
  if (voucherId) {
    await globalMutate(['voucher', voucherId]);
    await globalMutate(['voucher-events', voucherId]);
  }
  await globalMutate(
    (key) =>
      Array.isArray(key) &&
      (key[0] === 'vouchers' ||
        key[0] === 'funder-impact' ||
        key[0] === 'receipts' ||
      key[0] === 'beneficiary-wallet' ||
        key[0] === 'voucher' ||
        key[0] === 'voucher-events' ||
        key[0] === 'wallet-events' ||
        key[0] === 'admin-disputed-vouchers' ||
        key[0] === 'sponsor-match' ||
        key[0] === 'sponsor-match-of'),
  );
}

/** Invalidate all provider-related cache entries */
export async function invalidateProvider(
  providerAddress?: string,
): Promise<void> {
  if (providerAddress) {
    await globalMutate(['provider', providerAddress]);
  }
  await globalMutate(
    (key) =>
      Array.isArray(key) &&
      (key[0] === 'providers' ||
        key[0] === 'provider' ||
        key[0] === 'provider-stats' ||
        key[0] === 'provider-vouchers' ||
        key[0] === 'provider-standing' ||
        key[0] === 'admin-pending-providers'),
  );
}
