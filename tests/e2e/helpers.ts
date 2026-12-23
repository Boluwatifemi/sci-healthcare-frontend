import type { Locator, Page } from '@playwright/test';

import type { MockConfirmation, MockRpcCall } from '@/lib/e2e-seam';

/**
 * Shared Playwright helpers for end-to-end flow tests.
 *
 * - `useMockWallet` installs the mock wallet (an address, no keys) and the
 *   RPC recorder from src/lib/e2e-seam.ts. The app then behaves as if that
 *   wallet is connected and every contract call succeeds on mock chain.
 * - `mockBackend` serves the read API from in-memory fixtures. List queries
 *   return `vouchers` whatever the filter is; single-entity routes resolve
 *   from `provider` / `voucherById`.
 * - `mockInvokes` returns the recorded contract writes for assertions.
 */

/**
 * `delayMs` keeps mocked writes in flight for that long, so a test can
 * observe the unload guard during a pending transaction.
 */
export async function useMockWallet(
  page: Page,
  address: string,
  delayMs = 0,
  reads?: Record<string, unknown>,
): Promise<void> {
  await page.addInitScript(
    `window.__SCI_MOCK_WALLET__ = { address: '${address}' };
     window.__SCI_MOCK_RPC__ = { calls: [], args: [], delayMs: ${delayMs}, reads: ${JSON.stringify(reads ?? {})} };`,
  );
  // The analytics script tag is present in the test build; keep the request
  // itself inside the sandbox. (The analytics spec stubs window.plausible,
  // which is unaffected by this.)
  await page.route('https://plausible.io/**', (route) => route.abort());
}

/**
 * The chain without a wallet: contract calls are mocked, but nothing is
 * connected. Pair it with `installMockExtension` (mock-extension.ts) so the
 * app reaches a wallet through the real wallet kit.
 */
export async function useMockRpc(
  page: Page,
  confirmations: MockConfirmation[] = [],
): Promise<void> {
  await page.addInitScript((queue) => {
    window.__SCI_MOCK_RPC__ = { calls: [], args: [], confirmations: queue };
  }, confirmations);
  await page.route('https://plausible.io/**', (route) => route.abort());
}

export type BackendState = {
  provider?: Record<string, unknown>;
  /** Several providers at once, e.g. for the map's located/unlocated split. */
  providers?: Record<string, unknown>[];
  vouchers?: Record<string, unknown>[];
  voucherById?: Record<string, unknown>;
  /**
   * Per-voucher event log (`GET /vouchers/:id/events`, #18). An id left
   * out answers 404, exactly like an indexer that predates backend #13 —
   * the page then shows the timeline without transaction links.
   */
  /**
   * Indexer convergence (#9). After this many reads of `GET /vouchers/:id`,
   * the mock reports the voucher with `status`, simulating the indexer
   * catching up to a write (default: the 3rd read, ~3s into the backoff
   * poll). Earlier reads serve the fixture state, so write flows can assert
   * the pending state first and the new status after.
   */
  voucherConverges?: { status: string; afterReads?: number };
  voucherEventsById?: Record<string, unknown[]>;
  dailyStats?: Record<string, unknown>;
  /**
   * `GET /providers/:address/stats` (backend #10). When omitted the mock
   * derives the response from `vouchers`, matching what the indexer would
   * report for the same fixtures.
   */
  providerStats?: Record<string, unknown>;
  attesters?: Record<string, unknown>[];
  receipts?: {
    total: number;
    totalSpendDisplay: string;
    receipts: Record<string, unknown>[];
  };
  /**
   * `GET /ready` (#168). Defaults to a healthy, caught-up indexer; a
   * degraded body is served with 503, like a real readiness probe.
   */
  ready?: Record<string, unknown>;
  /** `GET /version` (#168). */
  version?: Record<string, unknown>;
  /** `GET /governance` contract-governance snapshot. */
  governance?: Record<string, unknown>;
  /**
   * `GET /services` service catalogue. Each item is a `ServiceCatalogueItem`
   * with `code`, `labels`, `clinicCount`, `minPrice`/`maxPrice` and an
   * optional `providers` array used by the service comparison page.
   */
  services?: Record<string, unknown>[];
  /**
   * `GET /services/:code` lookup, keyed by service code. Used by the service
   * comparison page. An omitted code answers 404.
   */
  serviceByCode?: Record<string, Record<string, unknown>>;
};

/**
 * Waits until React has taken over an element of the server-rendered page.
 *
 * `goto` resolves at the load event, which on a slow runner comes before
 * hydration. Text typed into a controlled field in between is lost, and so is
 * anything a test sets that hydration also writes.
 */
export async function hydrated(locator: Locator): Promise<void> {
  await locator.evaluate(async (element) => {
    while (!Object.keys(element).some((key) => key.startsWith('__reactProps$')))
      await new Promise((resolve) => setTimeout(resolve, 20));
    // Attached during the render; let the commit and its effects finish.
    await new Promise((resolve) =>
      requestAnimationFrame(() => setTimeout(resolve, 50)),
    );
  });
}

export async function mockBackend(
  page: Page,
  state: BackendState,
): Promise<void> {
  const providers = state.providers ?? (state.provider ? [state.provider] : []);
  const readsByVoucher = new Map<string, number>();
  await page.route('http://localhost:8080/**', (route) => {
    const url = new URL(route.request().url());
    const parts = url.pathname.split('/').filter(Boolean);
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });

    if (parts[0] === 'ready') {
      const ready = state.ready ?? {
        status: 'ready',
        checks: {
          database: true,
          network: 'testnet',
          indexedLedger: 512340,
          lagLedgers: 0,
          gapDetected: false,
        },
      };
      return json(ready, ready.status === 'ready' ? 200 : 503);
    }

    if (parts[0] === 'version') {
      return json(
        state.version ?? {
          version: '0.2.0',
          commit: 'abc1234def5678',
          network: 'testnet',
          rpcUrl: 'https://soroban-testnet.stellar.org',
          rpcUrls: ['https://soroban-testnet.stellar.org'],
          contracts: {
            registry: '',
            voucher: '',
            receipt: '',
            usdc: null,
            faucet: null,
          },
          indexerStartLedger: 500000,
          startedAt: '2026-06-01T00:00:00.000Z',
          uptimeSeconds: 3600,
        },
      );
    }

    if (parts[0] === 'stats') {
      if (parts[1] === 'daily') {
        return json(
          state.dailyStats ?? {
            days: 30,
            from: '2026-05-16T00:00:00.000Z',
            to: '2026-06-15T00:00:00.000Z',
            series: [
              {
                date: '2026-06-01',
                funded: { count: 4, amount: '120000000' },
                settled: { count: 2, amount: '60000000' },
                refunded: { count: 0, amount: '0' },
              },
            ],
          },
        );
      }
      return json({
        providers: providers.length,
        activeProviders: providers.length,
        vouchers: state.vouchers?.length ?? 0,
        settledVouchers: 0,
        settledValue: '0',
        receipts: 0,
      });
    }

    if (parts[0] === 'attesters') {
      const attesters = state.attesters ?? [
        {
          address: 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVAAA',
          active: true,
          addedAt: '2026-01-15T10:00:00.000Z',
          removedAt: null,
          attestations: 14,
          name: 'Red Cross Clinical Inspector',
          organisation: 'International Medical Verification',
        },
      ];
      return json({
        total: attesters.length,
        limit: 50,
        offset: 0,
        attesters,
      });
    }

    if (parts[0] === 'governance') {
      if (state.governance) return json(state.governance);
      return json({
        contracts: [
          {
            contract: 'CBPUQN6CNJCNGPKNEXB7UM4T7RINKQB7HQI5CXEOSQ5EFRHE4G4VKPSQ',
            label: 'voucher',
            currentAdmins: ['GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN'],
            pendingAdmins: [],
            changes: [
              {
                contract: 'CBPUQN6CNJCNGPKNEXB7UM4T7RINKQB7HQI5CXEOSQ5EFRHE4G4VKPSQ',
                contractLabel: 'voucher',
                admin: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN',
                action: 'added',
                txHash: 'abc123def456abc123def456abc123def456abc123def456abc123def4560001',
                at: '2026-01-10T12:00:00.000Z',
                ledger: 1000,
              },
            ],
          },
          {
            contract: 'CAMU635NRFEHATJ6MTY5SI43IAZ43KHPFXAQDQAST2AHKCHLSGWHVE4V',
            label: 'registry',
            currentAdmins: ['GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN'],
            pendingAdmins: [],
            changes: [],
          },
        ],
        updatedAt: '2026-06-15T10:00:00.000Z',
      });
    }
    if (parts[0] === 'receipts') {
      return json(
        state.receipts ?? { total: 0, totalSpendDisplay: '0.00', receipts: [] },
      );
    }

    if (parts[0] === 'providers') {
      if (parts.length === 3 && parts[2] === 'stats') {
        if (state.providerStats) return json(state.providerStats);
        const found = providers.find(
          (p) => (p as { address?: string }).address === parts[1],
        );
        if (!found) return json({ error: 'provider_not_found' }, 404);
        const vouchers = state.vouchers ?? [];
        const byStatus: Record<string, number> = {
          Funded: 0,
          Claimed: 0,
          Attested: 0,
          Settled: 0,
          Disputed: 0,
          Refunded: 0,
        };
        let settledValue = 0n;
        for (const v of vouchers) {
          const status = String((v as { status?: unknown }).status ?? '');
          byStatus[status] = (byStatus[status] ?? 0) + 1;
          if (status === 'Settled') {
            settledValue += BigInt(
              String((v as { amount?: unknown }).amount ?? '0'),
            );
          }
        }
        return json({
          address: (found as { address: string }).address,
          name: (found as { name?: string }).name ?? '',
          status: (found as { status?: string }).status ?? 'Active',
          vouchers: vouchers.length,
          byStatus,
          settledVouchers: byStatus.Settled,
          settledValue: settledValue.toString(),
          settledValueDisplay: '',
        });
      }
      if (parts.length === 2) {
        const found = providers.find(
          (p) => (p as { address?: string }).address === parts[1],
        );
        if (found) return json(found);
        return json({ message: 'Not found' }, 404);
      }
      return json({ total: providers.length, providers });
    }

    if (parts[0] === 'services') {
      const services = state.services ?? [];
      if (parts.length === 1) {
        return json({ total: services.length, services });
      }
      if (parts.length === 2 && parts[1] !== undefined) {
        const code = parts[1];
        const found = state.serviceByCode?.[code];
        if (found) return json(found);
        const byCode = services.find(
          (s) => String((s as { code?: unknown }).code) === code,
        );
        if (byCode) return json(byCode);
        return json({ message: 'Not found' }, 404);
      }
      return json({ message: 'Not found' }, 404);
    }

    if (parts[0] === 'vouchers') {
      // /vouchers/<id>/events — per-step transaction hashes (#18).
      if (parts.length === 3 && parts[2] === 'events' && parts[1] !== undefined) {
        const events = state.voucherEventsById?.[parts[1]];
        if (events) return json({ total: events.length, events });
        return json({ message: 'Not found' }, 404);
      }
      if (parts.length === 2) {
        const voucherId = parts[1]!;
        const converge = state.voucherConverges;
        if (converge) {
          const seen = (readsByVoucher.get(voucherId) ?? 0) + 1;
          readsByVoucher.set(voucherId, seen);
          if (seen > (converge.afterReads ?? 2)) {
            const raw =
              state.voucherById?.[voucherId] ??
              state.vouchers?.find((cand) => String(cand.id) === voucherId);
            if (raw && typeof raw === 'object') {
              return json({
                ...(raw as Record<string, unknown>),
                status: converge.status,
              });
            }
          }
        }
        const v = state.voucherById?.[voucherId];
        if (v) return json(v);
        return json({ message: 'Not found' }, 404);
      }
      const statusFilter = url.searchParams.get('status');
      const vouchers = statusFilter
        ? (state.vouchers ?? []).filter(
            (v) =>
              String((v as { status?: unknown }).status ?? '') === statusFilter,
          )
        : (state.vouchers ?? []);
      return json({ total: vouchers.length, vouchers });
    }

    return route.continue();
  });
}

/** Every call recorded by the RPC mock, in call order. */
export async function mockCalls(page: Page): Promise<MockRpcCall[]> {
  return page.evaluate(() => window.__SCI_MOCK_RPC__?.calls ?? []);
}

/** Contract writes recorded by the RPC mock, in call order. */
export async function mockInvokes(page: Page): Promise<MockRpcCall[]> {
  const calls = await mockCalls(page);
  return calls.filter((c) => c.kind === 'invoke');
}

/** Methods that reached the mock network, i.e. that the wallet signed. */
export async function mockSubmissions(page: Page): Promise<string[]> {
  const calls = await mockCalls(page);
  return calls.filter((c) => c.kind === 'submit').map((c) => c.method);
}

/**
 * The arguments of those writes, as base64 XDR, in the same order: index `i`
 * here is what `mockInvokes(page)[i]` carried. Lets a test assert a value the
 * UI never shows — that the date a funder picked became the `expires_at` the
 * contract was called with, for instance.
 */
export async function mockInvokeArgs(page: Page): Promise<string[][]> {
  return page.evaluate(() => {
    const mock = window.__SCI_MOCK_RPC__;
    if (!mock) return [];
    return mock.calls
      .map((call, i) => (call.kind === 'invoke' ? (mock.args[i] ?? []) : null))
      .filter((args): args is string[] => args !== null);
  });
}
