import {
  ApiError,
  createClient,
  type Attester,
  type DailyStats,
  type GovernanceResponse,
  type ListAttestersParams,
  type ListProvidersParams,
  type ListVouchersParams,
  type Provider,
  type ProviderStats,
  type ReadyStatus,
  type Receipt,
  type ServiceCatalogueItem,
  type ServicesResponse,
  type Stats,
  type VersionInfo,
  type Voucher as ClientVoucher,
  type VoucherEvent,
} from '@sci-healthcare/client';
import { parseVoucherEvents } from '@sci-healthcare/client';

export { parseVoucherEvents };

import { config } from './config';

/**
 * Typed read model served by the indexer. Never used for writes.
 *
 * The models and the HTTP client come from `@sci-healthcare/client`, which is
 * generated from the backend's OpenAPI contract, so a route or field change
 * in the indexer reaches this app as a type error instead of a runtime 404.
 */
export {
  ApiError,
  providerLocation,
  type Attester,
  type DailyRow,
  type DailyStats,
  type GovernanceChange,
  type GovernanceContract,
  type GovernanceResponse,
  type ListAttestersParams,
  type ListProvidersParams,
  type ListVouchersParams,
  type Provider,
  type ProviderLocation,
  type ProviderStats,
  type ReadyStatus,
  type Receipt,
  type ReceiptsResponse,
  type Service,
  type ServiceCatalogueItem,
  type ServicesResponse,
  type Stats,
  type VersionInfo,
  type VoucherEvent,
  type VoucherStatus,
  type VouchersResponse,
} from '@sci-healthcare/client';

/**
 * Deadline for a read that a page render is waiting on: the
 * `generateMetadata` behind a shared voucher or clinic link. The indexer host
 * sleeps when idle and can take 30–60s to wake, so a preview fetch gives up
 * quickly and the page falls back to the default title instead of hanging on
 * a cold API.
 */
export const METADATA_TIMEOUT_MS = 4_000;

/**
 * Dispute-resolution fields returned by the indexer (#47) that the generated
 * client does not describe yet. Kept as an extension of the shared model so
 * the rest of the voucher shape still comes from one place; delete this once
 * the OpenAPI schema publishes them.
 */
export type Voucher = ClientVoucher & {
  /** When resolved, whether the dispute resulted in settlement or refund. */
  disputeOutcome?: 'Settled' | 'Refunded' | string | null;
  /** Timestamp when the dispute was resolved by an administrator. */
  disputeResolvedAt?: string | null;
};

/** A voucher plus the receipt minted when it settled (`null` until then). */
export type VoucherDetail = Voucher & { receipt: Receipt | null };

/**
/**
 * Everything one patient's health wallet shows: their vouchers, the
 * receipts for the care already given, and what has been spent in total.
 */
export type BeneficiaryWallet = {
  vouchers: Voucher[];
  receipts: Receipt[];
  totalSpendDisplay: string | null;
};

/** The figures the admin overview reads in one go. */
export type AdminDashboard = {
  stats: Stats;
  ready: ReadyStatus;
  activeVouchers: number;
  disputedVouchers: number;
};

/**
 * True for a `GET /ready` body, whichever HTTP status it came with.
 *
 * A readiness probe conventionally answers 503 when degraded, with the same
 * body — and that body is the useful part: it says which check failed.
 */
export function isReadyStatus(body: unknown): body is ReadyStatus {
  if (!body || typeof body !== 'object') return false;
  const { status, checks } = body as { status?: unknown; checks?: unknown };
  return (
    (status === 'ready' || status === 'degraded') &&
    !!checks &&
    typeof checks === 'object'
  );
}

/** The shared client, pointed at the configured indexer. */
const client = createClient({ baseUrl: config.apiUrl });

/**
 * A client whose reads carry a deadline.
 *
 * `Client` takes its fetch implementation per client rather than per call,
 * so a caller that passes an abort signal (the link-preview layouts) gets a
 * small per-request client instead of the shared one. Reads like that happen
 * while a page is waiting, where an unbounded fetch is worse than a second
 * client.
 */
function timedClient(signal?: AbortSignal | null) {
  if (!signal) return client;
  return createClient({
    baseUrl: config.apiUrl,
    fetch: (input, init) => fetch(input, { ...init, signal }),
  });
}

export const api = {
  /**
   * Indexer readiness: database, indexed ledger and lag (#168).
   *
   * Fetched directly rather than through the shared client, whose error
   * handling would discard the body of a degraded (503) answer. Anything
   * that is not a readiness body — an unreachable host, a proxy error page —
   * still throws, and the status page reports the API as unreachable.
   */
  ready: async (): Promise<ReadyStatus> => {
    const base = config.apiUrl.replace(/\/+$/, '');
    let res: Response;
    try {
      res = await fetch(`${base}/ready`, {
        headers: { accept: 'application/json' },
      });
    } catch (cause) {
      throw new ApiError(
        0,
        'network_error',
        `Cannot reach the API at ${base}`,
        cause,
      );
    }
    const body: unknown = await res.json().catch(() => null);
    if (isReadyStatus(body)) return body;
    throw new ApiError(
      res.status,
      `http_${res.status}`,
      res.statusText || 'Readiness check failed',
    );
  },

  /** Build version, commit and network the indexer is running (#168). */
  version: (): Promise<VersionInfo> => client.version(),

  stats: (): Promise<Stats> => client.stats(),

  dailyStats: (days = 30): Promise<DailyStats> => client.dailyStats(days),

  providers: (params?: ListProvidersParams) => client.providers(params),

  provider: (address: string, init?: RequestInit): Promise<Provider> =>
    timedClient(init?.signal).provider(address),

  /** Aggregate voucher counts and settled value for one clinic (backend #10). */
  providerStats: (address: string): Promise<ProviderStats> =>
    client.providerStats(address),

  vouchers: (params: ListVouchersParams) => client.vouchers(params),

  /** Every voucher funded by an account, across all list-route pages. */
  funderVouchers: async (address: string): Promise<Voucher[]> => {
    const pageSize = 100;
    const all: Voucher[] = [];
    const seen = new Set<string>();
    let offset = 0;

    for (;;) {
      const page = await client.vouchers({
        funder: address,
        limit: pageSize,
        offset,
      });
      const countBeforePage = all.length;
      for (const voucher of page.vouchers) {
        if (seen.has(voucher.id)) continue;
        seen.add(voucher.id);
        all.push(voucher);
      }

      offset += page.vouchers.length;
      if (
        page.vouchers.length === 0 ||
        all.length === countBeforePage ||
        page.vouchers.length < pageSize ||
        (typeof page.total === 'number' && offset >= page.total)
      ) {
        return all;
      }
    }
  },

  /**
   * Every voucher received by a clinic, across list-route pages.
   *
   * The monthly earnings table needs the whole history, not the first page,
   * and `/vouchers` caps a page at 100 rows. The walk stops on a short page
   * or when the reported total is reached. `total` is read per page because
   * a write can land mid-walk; either boundary still yields a complete list
   * of what existed when the walk began, and SWR refetches on focus/live
   * updates anyway.
   */
  providerVouchers: async (address: string): Promise<Voucher[]> => {
    const pageSize = 100;
    const all: Voucher[] = [];
    for (;;) {
      const page = await client.vouchers({
        provider: address,
        limit: pageSize,
        offset: all.length,
      });
      all.push(...page.vouchers);
      if (
        page.vouchers.length < pageSize ||
        (typeof page.total === 'number' && all.length >= page.total)
      ) {
        return all;
      }
    }
  },

  /** Every receipt paid to a clinic, across the paginated receipts route. */
  providerReceipts: async (address: string): Promise<Receipt[]> => {
    const pageSize = 100;
    const all: Receipt[] = [];
    for (;;) {
      const page = await client.receipts({
        provider: address,
        limit: pageSize,
        offset: all.length,
      });
      all.push(...page.receipts);
      if (page.receipts.length < pageSize || all.length >= page.total) {
        return all;
      }
    }
  },

  voucher: async (id: string, init?: RequestInit): Promise<VoucherDetail> => {
    const voucher = await timedClient(init?.signal).voucher(id);
    return { ...voucher, receipt: voucher.receipt ?? null };
  },

  /**
   * A voucher's on-chain event log, in ledger order (#18, backend #13).
   *
   * Throws when the endpoint is unavailable — an indexer that predates it
   * answers 404 — and callers are expected to treat that as "no links",
   * not as a failure of the page.
   */
  voucherEvents: async (id: string, init?: RequestInit): Promise<VoucherEvent[]> =>
    parseVoucherEvents(
      await timedClient(init?.signal).voucherEvents(id),
    ),

  /**
   * Total value the indexer currently reports as open in escrow (#295).
   *
   * Walks every open status so the statistics page can compare its own
   * figure with the voucher contract's `escrow_summary`; the list route caps
   * a page, so stopping at the first page would understate the total.
   */
  openEscrowTotal: async (): Promise<bigint> => {
    const openStatuses = ['Funded', 'Claimed', 'Attested', 'Disputed'] as const;
    const pageSize = 100;
    let total = 0n;
    for (const status of openStatuses) {
      let offset = 0;
      for (;;) {
        const page = await client.vouchers({ status, limit: pageSize, offset });
        for (const v of page.vouchers) total += BigInt(v.amount || '0');
        offset += page.vouchers.length;
        if (
          page.vouchers.length < pageSize ||
          (typeof page.total === 'number' && offset >= page.total)
        ) {
          break;
        }
      }
    }
    return total;
  },

  receipts: (
    beneficiaryRef: string,
    params?: { limit?: number; offset?: number },
  ) => client.receipts({ beneficiaryRef, ...params }),

  /**
   * Full beneficiary health wallet. Both lists are paginated by the indexer;
   * do not silently present only its first page as a complete patient record.
   */
  beneficiaryWallet: async (
    beneficiaryRef: string,
  ): Promise<BeneficiaryWallet> => {
    const pageSize = 100;
    const vouchers: Voucher[] = [];
    for (;;) {
      const page = await client.vouchers({
        beneficiaryRef,
        limit: pageSize,
        offset: vouchers.length,
      });
      vouchers.push(...page.vouchers);
      if (
        page.vouchers.length < pageSize ||
        (typeof page.total === 'number' && vouchers.length >= page.total)
      ) {
        break;
      }
    }

    const firstReceiptPage = await client.receipts({
      beneficiaryRef,
      limit: pageSize,
      offset: 0,
    });
    const receipts = [...firstReceiptPage.receipts];
    while (
      receipts.length < firstReceiptPage.total &&
      firstReceiptPage.total > 0
    ) {
      const page = await client.receipts({
        beneficiaryRef,
        limit: pageSize,
        offset: receipts.length,
      });
      receipts.push(...page.receipts);
      if (page.receipts.length < pageSize) break;
    }

    return {
      vouchers,
      receipts,
      totalSpendDisplay: firstReceiptPage.totalSpendDisplay ?? null,
    };
  },

  /** Aggregates the existing indexer endpoints used by the admin overview. */
  adminDashboard: async (): Promise<AdminDashboard> => {
    const countByStatus = async (status: string): Promise<number> => {
      const pageSize = 100;
      let offset = 0;
      for (;;) {
        const page = await client.vouchers({ status, limit: pageSize, offset });
        if (typeof page.total === 'number') return page.total;
        offset += page.vouchers.length;
        if (page.vouchers.length < pageSize) return offset;
      }
    };

    const statuses = ['Funded', 'Claimed', 'Attested', 'Disputed'] as const;
    const [stats, ready, ...counts] = await Promise.all([
      client.stats(),
      api.ready(),
      ...statuses.map((status) => countByStatus(status)),
    ]);

    return {
      stats,
      ready,
      activeVouchers: counts.reduce((total, count) => total + count, 0),
      disputedVouchers: counts[statuses.length - 1] ?? 0,
    };
  },

  /** Attester directory and one attester record. */
  attesters: (params?: ListAttestersParams) => client.attesters(params),

  attester: (address: string): Promise<Attester> => client.attester(address),

  services: (): Promise<ServicesResponse> => client.services(),

  service: (code: number): Promise<ServiceCatalogueItem> => client.service(code),

  /** Contract governance snapshot: admins, pending nominations and history. */
  governance: (): Promise<GovernanceResponse> => client.governance(),
};
