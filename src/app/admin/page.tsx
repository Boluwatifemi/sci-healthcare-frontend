'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { AdminProtocolParametersSection } from '@/components/admin/AdminProtocolParametersSection';
import { useToast } from '@/components/Toast';
import { AdminBatchToolbar } from '@/components/AdminBatchToolbar';
import { LoadMore, useInfiniteList } from '@/components/InfiniteScroll';
import { ProviderReviewDetails } from '@/components/ProviderReviewDetails';
import { LocalEstimate } from '@/components/LocalEstimate';
import { SkeletonRow } from '@/components/Skeleton';
import { Alert, Button, Card, Empty, ExplorerLink, Modal } from '@/components/ui';
import { api, type Attester, type Provider, type Voucher } from '@/lib/api';
import { formatCurrency, toAmountInput } from '@/lib/amounts';
import { buildVoucherCsvRows, downloadCsv } from '@/lib/csv';
import { explorerTx } from '@/lib/config';
import { disputeReasonLabel } from '@/lib/disputes';
import { humaniseError, REGISTRY_ERRORS, VOUCHER_ERRORS } from '@/lib/errors';
import {
  invalidateProvider,
  invalidateVouchers,
  useAdminAccess,
  useAdminDashboard,
} from '@/lib/hooks';
import { registry, voucher as voucherContract, type ProviderStanding } from '@/lib/protocol';
import { parseSplitAmount, splitBreakdown } from '@/lib/split';
import { useWallet } from '@/lib/wallet';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { describeLag } from '@/lib/status';

const PAGE_SIZE = 50;

type AdminAction =
  | { kind: 'provider'; provider: Provider; status: ProviderStanding }
  | { kind: 'resolve'; voucher: Voucher; refundFunder: boolean }
  | { kind: 'split'; voucher: Voucher }
  | { kind: 'remove-attester'; attester: Attester };

function shortAddress(address: string): string {
  return `${address.slice(0, 6)}...${address.slice(-5)}`;
}

export default function AdminPage() {
  const router = useRouter();
  const { address, signTransaction, connect } = useWallet();
  const { isAdmin, isLoading: checkingAdmin, error: accessError } = useAdminAccess(address);
  const {
    dashboard,
    error: dashboardError,
    isLoading: dashboardLoading,
  } = useAdminDashboard(isAdmin);
  const { t } = useLocaleContext();
  const toast = useToast();
  const [action, setAction] = useState<AdminAction | null>(null);
  const [attesterAddress, setAttesterAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [quote, setQuote] = useState<{ voucherId: string; amounts: [bigint, bigint] } | null>(null);
  const [quoteError, setQuoteError] = useState<{ voucherId: string; message: string } | null>(null);
  const [quoteLoadingId, setQuoteLoadingId] = useState<string | null>(null);
  const [splitInput, setSplitInput] = useState('');
  const [splitQuote, setSplitQuote] = useState<{
    voucherId: string;
    gross: bigint;
    fee: bigint;
  } | null>(null);
  const [splitQuoteError, setSplitQuoteError] = useState<string | null>(null);
  const [splitQuoteLoading, setSplitQuoteLoading] = useState(false);
  const [selectedProviders, setSelectedProviders] = useState<Set<string>>(new Set());
  const [selectedVouchers, setSelectedVouchers] = useState<Set<string>>(new Set());
  const [selectedAttesters, setSelectedAttesters] = useState<Set<string>>(new Set());
  const [hiddenProviders, setHiddenProviders] = useState<Set<string>>(new Set());
  const [hiddenVouchers, setHiddenVouchers] = useState<Set<string>>(new Set());
  const [hiddenAttesters] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (address && !checkingAdmin && !isAdmin) router.replace('/');
  }, [address, checkingAdmin, isAdmin, router]);

  const {
    items: loadedProviders,
    total: providerTotal,
    error: providerError,
    mutate: mutateProviders,
    isLoading: loadingProviders,
    ...providerPages
  } = useInfiniteList(
    isAdmin ? 'admin-pending-providers' : null,
    (offset) => api.providers({ status: 'Pending', limit: PAGE_SIZE, offset }),
    (page) => page.providers,
    PAGE_SIZE,
  );
  const {
    items: loadedVouchers,
    total: voucherTotal,
    error: voucherError,
    mutate: mutateVouchers,
    isLoading: loadingVouchers,
    ...voucherPages
  } = useInfiniteList(
    isAdmin ? 'admin-disputed-vouchers' : null,
    (offset) => api.vouchers({ status: 'Disputed', limit: PAGE_SIZE, offset }),
    (page) => page.vouchers,
    PAGE_SIZE,
  );
  const {
    items: loadedAttesters,
    total: attesterTotal,
    error: attesterError,
    mutate: mutateAttesters,
    isLoading: loadingAttesters,
    ...attesterPages
  } = useInfiniteList(
    isAdmin ? 'admin-attesters' : null,
    (offset) => api.attesters({ all: true, limit: PAGE_SIZE, offset }),
    (page) => page.attesters,
    PAGE_SIZE,
  );

  function openResolution(voucher: Voucher, refundFunder: boolean) {
    setAction({ kind: 'resolve', voucher, refundFunder });
    setQuote(null);
    setQuoteError(null);
    if (refundFunder) {
      setQuoteLoadingId(null);
      return;
    }
    setQuoteLoadingId(voucher.id);
    void voucherContract
      .quote(BigInt(voucher.amount))
      .then((result) => {
        setQuote({ voucherId: voucher.id, amounts: result });
      })
      .catch((err: unknown) => {
        setQuoteError({
          voucherId: voucher.id,
          message: err instanceof Error ? err.message : String(err),
        });
      })
      .finally(() => {
        setQuoteLoadingId((current) => current === voucher.id ? null : current);
      });
  }

  // The fee is a contract read on the gross award. The preview only counts
  // when the quote matches the amount now in the field, so a slower earlier
  // answer cannot overwrite the current one.
  function requestSplitQuote(voucherId: string, gross: bigint) {
    setSplitQuoteLoading(true);
    setSplitQuoteError(null);
    voucherContract
      .quote(gross)
      .then(([fee]) => setSplitQuote({ voucherId, gross, fee }))
      .catch((err: unknown) => {
        setSplitQuote(null);
        setSplitQuoteError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setSplitQuoteLoading(false));
  }

  function changeSplitAmount(value: string, voucher: Voucher) {
    setSplitInput(value);
    const gross = parseSplitAmount(value, BigInt(voucher.amount));
    if (gross === null) {
      setSplitQuote(null);
      setSplitQuoteError(null);
      setSplitQuoteLoading(false);
      return;
    }
    requestSplitQuote(voucher.id, gross);
  }

  function openSplit(voucher: Voucher) {
    setAction({ kind: 'split', voucher });
    setSplitInput(toAmountInput(voucher.amount));
    setSplitQuote(null);
    requestSplitQuote(voucher.id, BigInt(voucher.amount));
  }

  async function submitAction() {
    if (!address || !action) return;
    setBusy(true);
    try {
      let result: { hash: string };
      if (action.kind === 'provider') {
        result = await registry.setProviderStatus(
          address,
          action.provider.address,
          action.status,
          signTransaction,
        );
        await Promise.all([mutateProviders(), invalidateProvider(action.provider.address)]);
      } else if (action.kind === 'resolve') {
        result = await voucherContract.resolveDispute(
          address,
          action.voucher.id,
          action.refundFunder,
          signTransaction,
        );
        await Promise.all([mutateVouchers(), invalidateVouchers(action.voucher.id)]);
      } else if (action.kind === 'split') {
        const gross = parseSplitAmount(splitInput, BigInt(action.voucher.amount));
        if (gross === null) throw new Error('Enter an amount within the escrow.');
        result = await voucherContract.resolveSplit(
          address,
          action.voucher.id,
          gross,
          signTransaction,
        );
        await Promise.all([mutateVouchers(), invalidateVouchers(action.voucher.id)]);
      } else {
        result = await registry.removeAttester(address, action.attester.address, signTransaction);
        await mutateAttesters();
      }
      toast.success(
        <>
          Transaction submitted.{' '}
          <ExplorerLink href={explorerTx(result.hash)}>View transaction</ExplorerLink>
        </>,
      );
      setAction(null);
    } catch (err) {
      toast.error(
        humaniseError(
          err,
          action.kind === 'resolve' || action.kind === 'split'
            ? VOUCHER_ERRORS
            : REGISTRY_ERRORS,
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function addAttester(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!address || !attesterAddress.trim()) return;
    setBusy(true);
    try {
      const result = await registry.addAttester(address, attesterAddress.trim(), signTransaction);
      setAttesterAddress('');
      await mutateAttesters();
      toast.success(
        <>
          Attester added.{' '}
          <ExplorerLink href={explorerTx(result.hash)}>View transaction</ExplorerLink>
        </>,
      );
    } catch (err) {
      toast.error(humaniseError(err, REGISTRY_ERRORS));
    } finally {
      setBusy(false);
    }
  }

  function toggleSelection(
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    id: string,
    checked: boolean,
  ) {
    setter((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleSelectAll(
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    ids: string[],
    checked: boolean,
  ) {
    setter((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  async function batchSetProviderStatus(status: ProviderStanding) {
    if (!address) return;
    const providers = loadedProviders.filter((p) =>
      selectedProviders.has(p.address),
    );
    if (providers.length === 0) return;
    setBusy(true);
    let done = 0;
    try {
      for (const provider of providers) {
        await registry.setProviderStatus(
          address,
          provider.address,
          status,
          signTransaction,
        );
        void invalidateProvider(provider.address);
        done += 1;
      }
      await mutateProviders();
      setSelectedProviders(new Set());
      toast.success(
        `${status === 'Active' ? 'Approved' : 'Rejected'} ${done} clinic${done === 1 ? '' : 's'}.`,
      );
    } catch (err) {
      toast.error(humaniseError(err, REGISTRY_ERRORS));
      if (done > 0) {
        await mutateProviders();
        setSelectedProviders(new Set());
      }
    } finally {
      setBusy(false);
    }
  }

  async function batchRemoveAttesters() {
    if (!address) return;
    const attesters = loadedAttesters.filter(
      (a) => a.active && selectedAttesters.has(a.address),
    );
    if (attesters.length === 0) return;
    setBusy(true);
    let done = 0;
    try {
      for (const attester of attesters) {
        await registry.removeAttester(address, attester.address, signTransaction);
        done += 1;
      }
      await mutateAttesters();
      setSelectedAttesters(new Set());
      toast.success("Removed " + done + " attester" + (done === 1 ? '' : 's') + ".");
    } catch (err) {
      toast.error(humaniseError(err, REGISTRY_ERRORS));
      if (done > 0) await mutateAttesters();
    } finally {
      setBusy(false);
    }
  }

  function exportSelectedProvidersCsv() {
    const providers = loadedProviders.filter((p) =>
      selectedProviders.has(p.address),
    );
    downloadCsv('pending-clinics.csv', [
      ['address', 'name', 'country', 'status'],
      ...providers.map((p) => [p.address, p.name, p.country, p.status]),
    ]);
  }

  function exportSelectedVouchersCsv() {
    const vouchers = loadedVouchers.filter((v) =>
      selectedVouchers.has(v.id),
    );
    downloadCsv('disputed-vouchers.csv', buildVoucherCsvRows(vouchers));
  }

  function exportSelectedAttestersCsv() {
    const attesters = loadedAttesters.filter((a) =>
      selectedAttesters.has(a.address),
    );
    downloadCsv('attesters.csv', [
      ['address', 'name', 'organisation', 'active', 'attestations'],
      ...attesters.map((a) => [
        a.address,
        a.name ?? '',
        a.organisation ?? '',
        a.active ? 'active' : 'inactive',
        a.attestations,
      ]),
    ]);
  }

  if (!address) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Admin console</h1>
        <Empty>
          <div className="space-y-3">
            <p>Connect the administrator wallet for both contracts.</p>
            <Button onClick={() => void connect()}>Connect wallet</Button>
          </div>
        </Empty>
      </div>
    );
  }

  if (checkingAdmin) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Admin console</h1>
        <div role="status" className="space-y-3">
          <span className="sr-only">Checking contract administrator…</span>
          <SkeletonRow />
          <SkeletonRow />
        </div>
      </div>
    );
  }

  if (!isAdmin) return null;

  const errors = [providerError, voucherError, attesterError].filter(Boolean);
  const settlementRate =
    dashboard && dashboard.stats.vouchers > 0
      ? `${((dashboard.stats.settledVouchers / dashboard.stats.vouchers) * 100).toFixed(1)}%`
      : dashboard
        ? '0.0%'
        : '—';
  const currentAction = action;
  const isProviderAction = currentAction?.kind === 'provider';
  const isResolution = currentAction?.kind === 'resolve';
  const isSplit = currentAction?.kind === 'split';
  const currentQuote = isResolution && quote?.voucherId === currentAction.voucher.id ? quote : null;
  const currentQuoteError = isResolution && quoteError?.voucherId === currentAction.voucher.id ? quoteError.message : null;
  const quoteLoading = isResolution && quoteLoadingId === currentAction.voucher.id;

  // The split preview only counts when the quote belongs to the amount now
  // in the field, so a stale async answer cannot be confirmed.
  const splitGross = isSplit
    ? parseSplitAmount(splitInput, BigInt(currentAction.voucher.amount))
    : null;
  const currentSplit =
    isSplit &&
    splitGross !== null &&
    splitQuote?.voucherId === currentAction.voucher.id &&
    splitQuote.gross === splitGross
      ? splitBreakdown(BigInt(currentAction.voucher.amount), splitGross, splitQuote.fee)
      : null;

  const confirmDisabled =
    busy ||
    quoteLoading ||
    splitQuoteLoading ||
    (!!isResolution && !currentAction.refundFunder && !currentQuote) ||
    (isSplit && !currentSplit);

  const visibleProviders = loadedProviders.filter(
    (provider) => !hiddenProviders.has(provider.address),
  );
  const visibleVouchers = loadedVouchers.filter(
    (voucher) => !hiddenVouchers.has(voucher.id),
  );
  const visibleAttesters = loadedAttesters.filter(
    (attester) => !hiddenAttesters.has(attester.address),
  );
  const selectedCount = visibleProviders.filter((p) => selectedProviders.has(p.address)).length +
    visibleVouchers.filter((v) => selectedVouchers.has(v.id)).length +
    visibleAttesters.filter((a) => selectedAttesters.has(a.address)).length;
  const allSelectableIds = [
    ...visibleProviders.map((p) => p.address),
    ...visibleVouchers.map((v) => v.id),
    ...visibleAttesters.map((a) => a.address),
  ];
  const allSelected = allSelectableIds.length > 0 && selectedCount === allSelectableIds.length;

  function selectAll(checked: boolean) {
    toggleSelectAll(
      setSelectedProviders,
      visibleProviders.map((provider) => provider.address),
      checked,
    );
    toggleSelectAll(
      setSelectedVouchers,
      visibleVouchers.map((voucher) => voucher.id),
      checked,
    );
    toggleSelectAll(
      setSelectedAttesters,
      visibleAttesters.map((attester) => attester.address),
      checked,
    );
  }

  return (
    <div className="space-y-8">
      <header className="border-b border-[var(--color-line)] pb-5">
        <p className="text-xs font-semibold uppercase text-[var(--color-brand)]">Protocol operations</p>
        <h1 className="mt-1 text-2xl font-semibold">Admin console</h1>
        <p className="mt-2 break-all text-sm text-[var(--color-ink-soft)]">
          Connected administrator: <code>{address}</code>
        </p>
      </header>

      {accessError && <Alert>{`Could not verify contract administrator: ${accessError}`}</Alert>}
      {errors.map((error) => <Alert key={String(error)}>{String(error)}</Alert>)}

      <section aria-labelledby="system-health-heading" className="space-y-3">
        <h2 id="system-health-heading" className="text-lg font-semibold">
          System health overview
        </h2>
        {dashboardError && (
          <Alert>{`Could not load the system health overview: ${dashboardError}`}</Alert>
        )}
        {dashboard?.ready.status === 'degraded' && (
          <Alert>
            The indexer reports degraded health. Check its readiness and ledger
            lag before investigating missing or stale records.
          </Alert>
        )}
        {dashboardLoading && !dashboard && (
          <p role="status" className="text-sm text-[var(--color-ink-soft)]">
            Loading system metrics…
          </p>
        )}
        {dashboard && (
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                label: 'Active vouchers',
                value: dashboard.activeVouchers.toLocaleString(),
              },
              {
                label: 'Settlement rate',
                value: settlementRate,
                detail: `${dashboard.stats.settledVouchers.toLocaleString()} of ${dashboard.stats.vouchers.toLocaleString()} vouchers settled`,
              },
              {
                label: 'Open disputes',
                value: dashboard.disputedVouchers.toLocaleString(),
              },
              {
                label: 'Indexer lag',
                value: describeLag(dashboard.ready.checks.lagLedgers),
              },
            ].map((metric) => (
              <Card key={metric.label} className="p-4">
                <dt className="text-xs font-medium uppercase tracking-wide text-[var(--color-ink-soft)]">
                  {metric.label}
                </dt>
                <dd className="mt-2 text-xl font-semibold">{metric.value}</dd>
                {'detail' in metric && (
                  <dd className="mt-1 text-xs text-[var(--color-ink-soft)]">
                    {metric.detail}
                  </dd>
                )}
              </Card>
            ))}
          </dl>
        )}
      </section>

      <section aria-labelledby="providers-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="providers-heading" className="text-lg font-semibold">Pending clinics</h2>
          <span className="text-sm text-[var(--color-ink-soft)]">{providerTotal} awaiting review</span>
        </div>
        <AdminBatchToolbar
          selectedCount={visibleProviders.filter((p) => selectedProviders.has(p.address)).length}
          busy={busy}
          onApprove={() => void batchSetProviderStatus('Active')}
          onReject={() => void batchSetProviderStatus('Suspended')}
          onExport={exportSelectedProvidersCsv}
          onDelete={() => {
            setHiddenProviders((current) => new Set([...current, ...selectedProviders]));
            setSelectedProviders(new Set());
          }}
          onClear={() => setSelectedProviders(new Set())}
        />
        {loadingProviders ? (
          <SkeletonRow />
        ) : !visibleProviders.length ? (
          <Empty>{providerError ? 'Clinic applications could not be loaded.' : 'No clinics are awaiting review.'}</Empty>
        ) : (
          <div className="divide-y divide-[var(--color-line)] border-y border-[var(--color-line)]">
            {visibleProviders.map((provider) => (
              <div key={provider.address} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <input
                    type="checkbox"
                    checked={selectedProviders.has(provider.address)}
                    disabled={busy}
                    onChange={(event) => toggleSelection(setSelectedProviders, provider.address, event.target.checked)}
                    aria-label={`Select clinic ${provider.name}`}
                    className="mt-1 h-4 w-4 rounded border-[var(--color-line)]"
                  />
                  <div className="min-w-0">
                    <h3 className="font-medium">{provider.name}</h3>
                    <p className="text-sm text-[var(--color-ink-soft)]">{provider.country}</p>
                    <code className="block break-all text-xs text-[var(--color-ink-soft)]">{provider.address}</code>
                    <ProviderReviewDetails provider={provider} />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button disabled={busy} onClick={() => setAction({ kind: 'provider', provider, status: 'Active' })}>Approve</Button>
                  <Button variant="danger" disabled={busy} onClick={() => setAction({ kind: 'provider', provider, status: 'Suspended' })}>Reject</Button>
                </div>
              </div>
            ))}
          </div>
        )}
        <LoadMore
          hasMore={providerPages.hasMore}
          loading={providerPages.isLoadingMore}
          failed={Boolean(providerError)}
          onLoadMore={providerPages.loadMore}
        />
      </section>

      <section aria-labelledby="disputes-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="disputes-heading" className="text-lg font-semibold">Disputed vouchers</h2>
          <span className="text-sm text-[var(--color-ink-soft)]">{voucherTotal} open disputes</span>
        </div>
        <AdminBatchToolbar
          selectedCount={visibleVouchers.filter((v) => selectedVouchers.has(v.id)).length}
          busy={busy}
          onExport={exportSelectedVouchersCsv}
          onDelete={() => {
            setHiddenVouchers((current) => new Set([...current, ...selectedVouchers]));
            setSelectedVouchers(new Set());
          }}
          onClear={() => setSelectedVouchers(new Set())}
        />
        {loadingVouchers ? (
          <SkeletonRow />
        ) : !visibleVouchers.length ? (
          <Empty>{voucherError ? 'Disputed vouchers could not be loaded.' : 'No vouchers are currently disputed.'}</Empty>
        ) : (
          <div className="divide-y divide-[var(--color-line)] border-y border-[var(--color-line)]">
            {visibleVouchers.map((voucher) => (
              <div key={voucher.id} className="space-y-3 py-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={selectedVouchers.has(voucher.id)}
                      disabled={busy}
                      onChange={(event) => toggleSelection(setSelectedVouchers, voucher.id, event.target.checked)}
                      aria-label={`Select voucher ${voucher.id}`}
                      className="mt-1 h-4 w-4 rounded border-[var(--color-line)]"
                    />
                    <div><p className="text-xs uppercase text-[var(--color-ink-soft)]">Voucher</p><p className="font-medium">#{voucher.id}</p></div>
                  </div>
                  <div>
                    <p className="text-xs uppercase text-[var(--color-ink-soft)]">Escrow</p>
                    <p>{formatCurrency(voucher.amount)}</p>
                    <LocalEstimate amount={voucher.amount} className="block" />
                  </div>
                  <div><p className="text-xs uppercase text-[var(--color-ink-soft)]">Clinic</p><p className="break-words">{voucher.provider.name}</p><code className="break-all text-xs text-[var(--color-ink-soft)]">{shortAddress(voucher.provider.address)}</code></div>
                  <div><p className="text-xs uppercase text-[var(--color-ink-soft)]">Funder</p><code className="break-all text-xs">{shortAddress(voucher.funder)}</code></div>
                </div>
                <p className="text-sm">
                  <span className="font-medium">Funder&apos;s reason: </span>
                  {voucher.disputeReason == null
                    ? 'No reason code supplied by the indexer.'
                    : `#${voucher.disputeReason}: ${disputeReasonLabel(voucher.disputeReason)}`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="danger" disabled={busy} onClick={() => openResolution(voucher, true)}>Refund funder</Button>
                  <Button disabled={busy} onClick={() => openResolution(voucher, false)}>Pay clinic</Button>
                  <Button variant="ghost" disabled={busy} onClick={() => openSplit(voucher)}>
                    {t('admin.split.button')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
        <LoadMore
          hasMore={voucherPages.hasMore}
          loading={voucherPages.isLoadingMore}
          failed={Boolean(voucherError)}
          onLoadMore={voucherPages.loadMore}
        />
      </section>

      <section aria-labelledby="attesters-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="attesters-heading" className="text-lg font-semibold">Attesters</h2>
          <span className="text-sm text-[var(--color-ink-soft)]">{attesterTotal} records</span>
        </div>
        <Card className="p-4">
          <form onSubmit={(event) => void addAttester(event)} className="flex flex-col gap-2 sm:flex-row">
            <label className="sr-only" htmlFor="new-attester-address">Stellar address</label>
            <input
              id="new-attester-address"
              value={attesterAddress}
              onChange={(event) => setAttesterAddress(event.target.value)}
              placeholder="G... Stellar address"
              autoComplete="off"
              className="min-w-0 flex-1 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
            />
            <Button type="submit" disabled={busy || !attesterAddress.trim()}>Add attester</Button>
          </form>
        </Card>
        <AdminBatchToolbar
          selectedCount={visibleAttesters.filter((a) => selectedAttesters.has(a.address)).length}
          busy={busy}
          onExport={exportSelectedAttestersCsv}
          onDelete={() => void batchRemoveAttesters()}
          deleteLabel="Delete"
          onClear={() => setSelectedAttesters(new Set())}
        />
        {loadingAttesters ? (
          <SkeletonRow />
        ) : !visibleAttesters.length ? (
          <Empty>{attesterError ? 'Attesters could not be loaded.' : 'No attesters are registered.'}</Empty>
        ) : (
          <div className="divide-y divide-[var(--color-line)] border-y border-[var(--color-line)]">
            {visibleAttesters.map((attester) => (
              <div key={attester.address} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <input
                    type="checkbox"
                    checked={selectedAttesters.has(attester.address)}
                    disabled={busy}
                    onChange={(event) => toggleSelection(setSelectedAttesters, attester.address, event.target.checked)}
                    aria-label={`Select attester ${attester.name || attester.organisation || attester.address}`}
                    className="mt-1 h-4 w-4 rounded border-[var(--color-line)]"
                  />
                  <div className="min-w-0">
                    <p className="font-medium">{attester.name || attester.organisation || 'Attester'}</p>
                    <code className="block break-all text-xs text-[var(--color-ink-soft)]">{attester.address}</code>
                    <p className="text-xs text-[var(--color-ink-soft)]">{attester.active ? 'Active' : 'Inactive'} · {attester.attestations} attestations</p>
                  </div>
                </div>
                {attester.active && (
                  <Button variant="danger" disabled={busy} onClick={() => setAction({ kind: 'remove-attester', attester })}>Remove</Button>
                )}
              </div>
            ))}
          </div>
        )}
        <LoadMore
          hasMore={attesterPages.hasMore}
          loading={attesterPages.isLoadingMore}
          failed={Boolean(attesterError)}
          onLoadMore={attesterPages.loadMore}
        />
      </section>

      <AdminProtocolParametersSection t={t} />

      <Modal
        open={!!action}
        onClose={() => { if (!busy) setAction(null); }}
        title={
          isProviderAction
            ? `${currentAction.status === 'Active' ? 'Approve' : 'Reject'} clinic`
            : isResolution || isSplit
              ? `Resolve voucher #${currentAction.voucher.id}`
              : 'Remove attester'
        }
        actions={(
          <>
            <Button
              variant={isProviderAction && currentAction.status === 'Suspended' || isResolution && currentAction.refundFunder || currentAction?.kind === 'remove-attester' ? 'danger' : 'primary'}
              disabled={confirmDisabled}
              onClick={() => void submitAction()}
            >
              {busy ? 'Submitting…' : 'Confirm transaction'}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setAction(null)}>Cancel</Button>
          </>
        )}
      >
        <div className="space-y-3">
          {isProviderAction && (
            <p>Set <strong>{currentAction.provider.name}</strong> ({shortAddress(currentAction.provider.address)}) to <strong>{currentAction.status}</strong>.</p>
          )}
          {isResolution && currentAction.refundFunder && (
            <p>
              The funder <code className="break-all">{currentAction.voucher.funder}</code> receives the full escrow of{' '}
              <strong>{formatCurrency(currentAction.voucher.amount)}</strong>. The clinic receives nothing.
            </p>
          )}
          {isResolution && !currentAction.refundFunder && (
            <div>
              {quoteLoading && <p role="status">Calculating the clinic payout…</p>}
              {currentQuoteError && <Alert>{`Could not calculate the contract payout: ${currentQuoteError}`}</Alert>}
              {currentQuote && (
                <p>
                  <strong>{currentAction.voucher.provider.name}</strong> (<code className="break-all">{currentAction.voucher.provider.address}</code>) receives{' '}
                  <strong>{formatCurrency(currentQuote.amounts[1])}</strong>; the protocol fee is {formatCurrency(currentQuote.amounts[0])}. The funder receives nothing.
                </p>
              )}
            </div>
          )}
          {isSplit && currentAction?.kind === 'split' && (
            <div className="space-y-3">
              <label className="block">
                <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
                  {t('admin.split.amountLabel')}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={splitInput}
                  onChange={(event) => changeSplitAmount(event.target.value, currentAction.voucher)}
                  aria-label={t('admin.split.amountLabel')}
                  className="mono mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
                />
              </label>
              <p className="text-xs text-[var(--color-ink-soft)]">
                {t('admin.split.amountHint', {
                  amount: formatCurrency(currentAction.voucher.amount),
                })}
              </p>
              {splitInput.trim() !== '' && splitGross === null && (
                <Alert>
                  {t('admin.split.invalid', {
                    amount: formatCurrency(currentAction.voucher.amount),
                  })}
                </Alert>
              )}
              {splitQuoteLoading && <p role="status">{t('admin.split.loading')}</p>}
              {splitQuoteError && (
                <Alert>
                  {t('admin.split.error', { message: splitQuoteError })}
                </Alert>
              )}
              {currentSplit && (
                <div className="space-y-1 text-sm">
                  <p>
                    {t('admin.split.clinicReceives', {
                      clinic: currentAction.voucher.provider.name,
                      net: formatCurrency(currentSplit.providerNet),
                      fee: formatCurrency(currentSplit.fee),
                    })}
                  </p>
                  <p>
                    {t('admin.split.funderReceives', {
                      amount: formatCurrency(currentSplit.toFunder),
                    })}
                  </p>
                  <p className="text-xs text-[var(--color-ink-soft)]">
                    {t('admin.split.sum', {
                      amount: formatCurrency(currentSplit.escrow),
                    })}
                  </p>
                </div>
              )}
            </div>
          )}
          {currentAction?.kind === 'remove-attester' && (
            <p>Revoke attester access for <code className="break-all">{currentAction.attester.address}</code>.</p>
          )}
          <p className="text-xs text-[var(--color-ink-soft)]">Review the recipient and outcome carefully. This transaction is recorded on chain.</p>
        </div>
      </Modal>
    </div>
  );
}
