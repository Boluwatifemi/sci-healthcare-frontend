'use client';

import { useRouter } from 'next/navigation';
import { useDeferredValue, useMemo, useState, useSyncExternalStore } from 'react';
import useSWR from 'swr';

import { formatUsdc, toAmountInput, toBaseUnits } from '@/lib/amounts';
import { trackEvent } from '@/lib/analytics';
import { settleableVouchers } from '@/lib/batch-settle';
import type { VoucherStatus } from '@/lib/api';
import {
  monthlyEarnings,
  summariseDailyEarnings,
  summariseEarnings,
} from '@/lib/clinic-earnings';
import { explorerTx } from '@/lib/config';
import { humaniseError, REGISTRY_ERRORS } from '@/lib/errors';
import {
  useLiveUpdates,
  useProvider,
  useProviderReceipts,
  useProviderStats,
  useProviderVouchers,
  useVouchers,
} from '@/lib/hooks';
import { registry, voucher as protocol, type ProviderStanding } from '@/lib/protocol';
import {
  VOUCHER_STATUSES,
  filterVouchers,
  serviceOptions,
  statusCounts,
} from '@/lib/voucher-filters';
import { useWallet } from '@/lib/wallet';
import { ClinicChecklist } from '@/components/ClinicChecklist';
import { OfflineClaimQueue } from '@/components/OfflineClaimQueue';
import { RecentVouchers } from '@/components/RecentVouchers';
import { Sep24Cashout } from '@/components/Sep24Cashout';
import { WidgetBoundary } from '@/components/WidgetBoundary';
import {
  ClinicAnalyticsSection,
  ClinicCapacitySection,
  ClinicDailySummarySection,
  ClinicDocumentsSection,
  ClinicEarningsSection,
  ClinicPriceScheduleSection,
  ClinicRegistrationSection,
  ClinicServiceManagerSection,
  ClinicVoucherQueueSection,
  STANDING_TEXT,
  useClinicDesk,
} from '@/components/clinic-desk';

import { useLocaleContext } from '@/i18n/LocaleContext';
import { useNow } from '@/lib/hooks/useNow';
import { VoucherAdvancedFilters } from '@/components/my-vouchers';

type ClinicTab = 'desk' | 'analytics' | 'documents';

const CLINIC_TABS: Array<{ id: ClinicTab; labelKey: string }> = [
  { id: 'desk', labelKey: 'clinic.tabs.desk' },
  { id: 'analytics', labelKey: 'clinic.tabs.analytics' },
  { id: 'documents', labelKey: 'clinic.tabs.documents' },
];

export default function ClinicDeskPage() {
  const router = useRouter();
  const { address, signTransaction, connect } = useWallet();
  const { t, locale } = useLocaleContext();

  const [busy, setBusy] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const toast = useToast();

  const [name, setName] = useState('');
  const [country, setCountry] = useState('');
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const [price, setPrice] = useState('');
  // Delisting takes a second click, like disputing.
  const [confirmRemove, setConfirmRemove] = useState<number | null>(null);
  // Incoming-voucher filters. A clerk reads one number off a patient's pass,
  // so the list narrows by status and by that number, together.
  const [statusFilter, setStatusFilter] = useState<VoucherStatus | null>(null);
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [serviceFilter, setServiceFilter] = useState('');

  // Settling every due voucher in one go, with progress and a summary.
  const [settleAllBusy, setSettleAllBusy] = useState(false);
  const [settleProgress, setSettleProgress] = useState<{
    done: number;
    total: number;
    currentId: string;
  } | null>(null);
  const [settleSummary, setSettleSummary] = useState<{
    settled: string[];
    failed: { id: string; error: string }[];
  } | null>(null);

  // SWR cached reads (#63)
  const { provider, mutate: mutateProvider } = useProvider(address);
  const { vouchers, mutate: mutateVouchers } = useVouchers(
    address ? { provider: address } : null,
  );
  const { data: status, mutate: mutateStatus } = useSWR(
    address ? ['registry:status', address] : null,
    () => registry.providerStatus(address!),
  );

  const standing: Standing =
    status !== undefined
      ? (status ?? 'Unregistered')
      : provider
        ? provider.status
        : null;

  // Only a registered clinic has statistics to read; an unregistered wallet
  // would get a 404 from the endpoint on every page load.
  const earningsAddress = standing && standing !== 'Unregistered' ? address : null;
  const {
    stats: clinicStats,
    error: statsError,
    mutate: mutateStats,
  } = useProviderStats(earningsAddress);
  const {
    vouchers: earningsVouchers,
    error: earningsError,
    isLoading: earningsLoading,
    mutate: mutateEarningsVouchers,
  } = useProviderVouchers(earningsAddress);
  const {
    receipts: earningsReceipts,
    error: receiptsError,
    isLoading: receiptsLoading,
    mutate: mutateEarningsReceipts,
  } = useProviderReceipts(earningsAddress);

  const earnings = useMemo(() => summariseEarnings(earningsVouchers), [earningsVouchers]);
  const months = useMemo(() => monthlyEarnings(earningsVouchers), [earningsVouchers]);
  const now = useNow();
  const timeZone = useSyncExternalStore(
    subscribeToTimeZone,
    getBrowserTimeZone,
    getServerTimeZone,
  );
  const dailyEarnings = useMemo(
    () =>
      timeZone
        ? summariseDailyEarnings(earningsVouchers, earningsReceipts, new Date(now), timeZone)
        : null,
    [earningsVouchers, earningsReceipts, now, timeZone],
  );
  // Distinguish "nothing earned yet" from "the vouchers could not be read":
  // the first is worth showing as zero, the second is not.
  const earningsReady = !earningsLoading && !earningsError;

  // Live SSE stream with automatic fallback to polling (#64)
  useLiveUpdates({ providerAddress: address ?? undefined });

  const refreshAll = () => {
    void mutateProvider();
    void mutateVouchers();
    void mutateStatus();
    void mutateStats();
    void mutateEarningsVouchers();
    void mutateEarningsReceipts();
  };

  const services = (provider?.services ?? []).filter((s) => s.active !== false);

  // Vouchers past their dispute window, in list order. Everything else is
  // left alone: a voucher still inside its window cannot be settled, and a
  // batch must not try.
  const settleable = settleableVouchers(vouchers);

  const deferredSearch = useDeferredValue(search);

  async function settleAll() {
    if (!address) return void connect();
    const due = settleableVouchers(vouchers);
    if (due.length === 0) return;

    setSettleAllBusy(true);
    setSettleSummary(null);
    setSettleProgress({ done: 0, total: due.length, currentId: due[0].id });
    try {
      const result = await protocol.settleMany(
        address,
        due.map((voucher) => voucher.id),
        signTransaction,
        (done, total, currentId) =>
          setSettleProgress({ done, total, currentId }),
      );
      result.settled.forEach(() => trackEvent('voucher_settled'));
      const failed = result.failed.map((failure) => ({
        id: failure.id,
        error: humaniseError(failure.error, undefined, locale),
      }));
      setSettleSummary({ settled: result.settled, failed });
    } catch (err) {
      toast.error(humaniseError(err, undefined, locale));
    } finally {
      setSettleAllBusy(false);
      setSettleProgress(null);
      refreshAll();
    }
  }

  async function submit(fn: () => Promise<{ hash: string }>, table = REGISTRY_ERRORS) {
    if (!address) return void connect();
    setBusy(true);
    try {
      const res = await fn();
      setConfirmRemove(null);
      refreshAll();
      toast.success(
        <>
          {t('common.submitted')}{' '}
          <ExplorerLink href={explorerTx(res.hash)}>{t('common.viewTransaction')}</ExplorerLink>{' '}
          {t('common.indexerCatchUp')}
        </>,
      );
    } catch (err) {
      toast.error(humaniseError(err, table, locale));
    } finally {
      setBusy(false);
    }
  }

  function edit(s: { code: number; label: string; price: string }) {
    setCode(String(s.code));
    setLabel(s.label);
    setPrice(toAmountInput(s.price));
  }

  if (!address) {
    return <Empty>{t('clinic.connectWallet')}</Empty>;
  }

  const editing = services.some((s) => String(s.code) === code);

  const counts = statusCounts(vouchers);
  const statusTabs = VOUCHER_STATUSES.filter(
    (s) => counts[s] > 0 || s === statusFilter,
  );
  const selectedService =
    /^\d+$/.test(serviceFilter) ? Number(serviceFilter) : null;
  const visibleVouchers = filterVouchers(vouchers, {
    status: statusFilter,
    clinic: null,
    search: deferredSearch,
    fromDate,
    toDate,
    minAmount,
    maxAmount,
    serviceCode: selectedService,
  });
  const filtering =
    statusFilter !== null ||
    search.trim() !== '' ||
    Boolean(fromDate || toDate || minAmount || maxAmount || serviceFilter);

  function clearFilters() {
    setStatusFilter(null);
    setSearch('');
    setFromDate('');
    setToDate('');
    setMinAmount('');
    setMaxAmount('');
    setServiceFilter('');
  }

  return (
    <div className="clinic-desk-page space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{d.t('clinic.title')}</h1>
          <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
            {d.standing === null ? d.t('clinic.checking') : STANDING_TEXT[d.standing]}
          </p>
          {d.standing !== null &&
            d.standing !== 'Unregistered' &&
            d.capacity !== undefined && (
              <p
                className={`mt-1 text-sm font-medium ${
                  d.full
                    ? 'text-[var(--color-danger)]'
                    : 'text-[var(--color-brand)]'
                }`}
              >
                {d.full
                  ? d.t('clinic.capacityFull')
                  : d.capacity === 0
                    ? d.t('clinic.capacityUnlimitedShort', {
                        open: d.outstanding ?? 0,
                      })
                    : d.t('clinic.capacityOutstanding', {
                        open: d.outstanding ?? 0,
                        max: d.capacity,
                      })}
              </p>
            )}
        </div>
        <div>
          <Button
            variant="ghost"
            onClick={() => d.setScannerOpen(true)}
            className="flex items-center gap-1.5"
            aria-label="Scan voucher QR code"
          >
            <svg
              aria-hidden="true"
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="7" height="7" />
              <rect x="14" y="3" width="7" height="7" />
              <rect x="14" y="14" width="7" height="7" />
              <rect x="3" y="14" width="7" height="7" />
            </svg>
            <span>{d.t('clinic.scanVoucherQr')}</span>
          </Button>
        </div>
      </div>

      {d.scannerOpen && (
        <WidgetBoundary label="The scanner">
          <QrScannerModal
            open={d.scannerOpen}
            onClose={() => d.setScannerOpen(false)}
            onScan={(voucherId, presenceSecret) => {
              d.setScannerOpen(false);
              // The code stays in memory; it is never put in a URL or stored.
              if (presenceSecret) {
                saveScannedPresenceCode(voucherId, presenceSecret);
              }
              d.router.push(`/vouchers/${voucherId}`);
            }}
          />
        </WidgetBoundary>
      )}

      <div role="group" aria-label={d.t('clinic.tabs.label')} className="flex flex-wrap gap-2">
        {CLINIC_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`inline-flex max-sm:min-h-11 items-center rounded-full border px-4 py-1.5 text-sm font-medium transition ${
              tab === item.id
                ? 'border-transparent bg-[var(--color-brand)] text-[var(--color-brand-text)]'
                : 'border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink-soft)] hover:bg-[var(--color-canvas)] hover:text-[var(--color-ink)]'
            }`}
          >
            {d.t(item.labelKey)}
          </button>
        ))}
      </div>

      {tab === 'analytics' && (
        <ClinicAnalyticsSection
          vouchers={d.earningsVouchers}
          receipts={d.earningsReceipts}
          now={d.now}
          t={d.t}
        />
      )}

      {tab === 'documents' && (
        <ClinicDocumentsSection clinicAddress={d.address} t={d.t} />
      )}

      {tab === 'desk' && (
        <>
      {d.standing !== null && (d.standing === 'Unregistered' || d.provider !== null) && (
        <ClinicChecklist
          status={d.standing}
          services={d.provider?.services ?? []}
          vouchers={d.earningsVouchers}
        />
      )}
      <RecentVouchers />
      <OfflineClaimQueue />

      {d.standing !== null && d.standing !== 'Unregistered' && (
        <ClinicDailySummarySection
          dailyEarnings={d.dailyEarnings}
          earningsLoading={d.loadingEarnings}
          receiptsLoading={d.receiptsLoading}
          earningsError={d.earningsError}
          receiptsError={d.receiptsError}
          now={d.now}
          timeZone={d.timeZone}
          locale={d.locale}
          t={d.t}
        />
      )}

      {d.standing !== null && d.standing !== 'Unregistered' && (
        <div className="space-y-3">
          <ClinicEarningsSection
            clinicStats={d.stats}
            earnings={d.earnings}
            earningsReady={!d.loadingEarnings && d.earnings !== null}
            earningsLoading={d.loadingEarnings}
            statsError={d.statsError}
            earningsError={d.earningsError}
            months={d.months}
            locale={d.locale}
            t={d.t}
          />
          <Link href="/clinic/earnings" className="inline-block text-sm underline">
            {d.t('earningsPage.viewHistory')}
          </Link>
        </div>
      )}

      {d.standing === 'Unregistered' && (
        <ClinicRegistrationSection
          name={d.name}
          setName={d.setName}
          country={d.country}
          setCountry={d.setCountry}
          submitting={d.busy}
          registerClinic={() =>
            void d.submit(() =>
              registry.registerProvider(d.address!, d.name, d.country, d.signTransaction!),
            )
          }
          t={d.t}
        />
      )}

      {d.standing === 'Active' && (
        <ClinicServiceManagerSection
          services={d.provider?.services ?? []}
          editingCode={d.editingCode}
          code={d.code}
          setCode={d.setCode}
          label={d.label}
          setLabel={d.setLabel}
          price={d.price}
          setPrice={d.setPrice}
          submitting={d.busy}
          saveService={() =>
            void d.submit(async () => {
              const res = await registry.upsertService(
                d.address!,
                Number(d.code),
                d.label,
                toBaseUnits(d.price),
                d.signTransaction!,
              );
              d.resetServiceForm();
              return res;
            })
          }
          removeService={(serviceCode) =>
            void d.submit(() =>
              registry.removeService(d.address!, serviceCode, d.signTransaction!),
            )
          }
          edit={d.edit}
          resetServiceForm={d.resetServiceForm}
          locale={d.locale}
          t={d.t}
        />
      )}

      {d.standing === 'Active' && (
        <ClinicCapacitySection
          capacity={d.capacity}
          submitting={d.busy}
          onSave={(maxOutstanding) =>
            void d.submit(() =>
              registry.setCapacity(
                d.address!,
                maxOutstanding,
                d.signTransaction!,
              ),
            )
          }
          t={d.t}
        />
      )}

      {d.standing === 'Active' && (
        <ClinicPriceScheduleSection
          services={(d.provider?.services ?? []).filter(
            (service) => service.active !== false,
          )}
          now={d.now}
          submitting={d.busy}
          onSchedule={(code, price, effectiveAt) =>
            void d.submit(() =>
              registry.scheduleServicePrice(
                d.address!,
                code,
                price,
                effectiveAt,
                d.signTransaction!,
              ),
            )
          }
          t={d.t}
        />
      )}

      {d.standing === 'Active' && d.provider?.country && (
        <Sep24Cashout
          account={d.address}
          country={d.provider.country}
          signTransaction={d.signTransaction!}
        />
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{t('clinic.incomingVouchers')}</h2>
          {settleable.length > 0 && (
            <Button
              disabled={settleAllBusy}
              onClick={() => void settleAll()}
            >
              {settleAllBusy
                ? t('clinic.settlingCount', {
                    done: settleProgress?.done ?? 0,
                    total: settleProgress?.total ?? settleable.length,
                  })
                : t('clinic.settleAll', { count: settleable.length })}
            </Button>
          )}
        </div>
        {settleProgress && (
          <div
            role="status"
            className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] p-3 text-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-ink-soft)]">
              <span>{t('clinic.settlingVoucher', { id: settleProgress.currentId })}</span>
              <span className="mono font-medium">
                {t('clinic.settledOf', {
                  done: settleProgress.done,
                  total: settleProgress.total,
                })}
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={settleProgress.total}
              aria-valuenow={settleProgress.done}
              aria-label={t('clinic.settleAllProgress')}
              className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-line)]"
            >
              <div
                className="h-full bg-[var(--color-brand)] transition-all duration-300"
                style={{
                  width: `${(settleProgress.done / settleProgress.total) * 100}%`,
                }}
              />
            </div>
          </div>
        )}
        {settleSummary && (
          <div className="space-y-2">
            {settleSummary.settled.length > 0 && (
              <Alert kind="success">
                {t('clinic.settledSummary')}{' '}
                {settleSummary.settled.map((id) => `#${id}`).join(', ')}.
              </Alert>
            )}
            {settleSummary.failed.length > 0 && (
              <Alert>
                {t('clinic.settleFailedSummary')}{' '}
                {settleSummary.failed
                  .map((f) => `#${f.id} (${f.error})`)
                  .join(', ')}
                .
              </Alert>
            )}
          </div>
        )}
        {vouchers.length === 0 && <Empty>{t('clinic.noIncoming')}</Empty>}
        {vouchers.length > 0 && (
          <Card className="space-y-3 p-4">
            <div
              role="group"
              aria-label={t('clinic.filterByStatus')}
              className="flex flex-wrap gap-2"
            >
              <StatusTab
                active={statusFilter === null}
                count={vouchers.length}
                onClick={() => setStatusFilter(null)}
              >
                {t('clinic.allStatuses')}
              </StatusTab>
              {statusTabs.map((s) => (
                <StatusTab
                  key={s}
                  active={statusFilter === s}
                  count={counts[s]}
                  onClick={() => setStatusFilter(s)}
                >
                  {s}
                </StatusTab>
              ))}
            </div>
            <label className="block">
              <span className="block text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
                {t('clinic.searchVoucherNumber')}
              </span>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('clinic.searchVoucherPlaceholder')}
                className="mono mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm sm:max-w-xs"
              />
            </label>
            <VoucherAdvancedFilters
              fromDate={fromDate}
              toDate={toDate}
              minAmount={minAmount}
              maxAmount={maxAmount}
              serviceCode={serviceFilter}
              services={serviceOptions(vouchers)}
              onChange={(key, value) => {
                if (key === 'fromDate') setFromDate(value);
                else if (key === 'toDate') setToDate(value);
                else if (key === 'minAmount') setMinAmount(value);
                else if (key === 'maxAmount') setMaxAmount(value);
                else setServiceFilter(value);
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-ink-soft)]">
              <span aria-live="polite">
                {t('clinic.showingVouchers', {
                  shown: visibleVouchers.length,
                  total: vouchers.length,
                  count: vouchers.length,
                })}
              </span>
              {filtering && (
                <Button
                  variant="ghost"
                  className="px-3 py-1.5 text-xs"
                  onClick={clearFilters}
                >
                  {t('clinic.clearFilters')}
                </Button>
              )}
            </div>
          </Card>
        )}
        {vouchers.length > 0 && visibleVouchers.length === 0 && (
          <Empty>
            {t('clinic.noMatchingVouchers')}{' '}
            <button
              type="button"
              onClick={clearFilters}
              className="font-medium underline underline-offset-2 hover:no-underline"
            >
              {t('clinic.clearFilters')}
            </button>
          </Empty>
        )}
        <div className="space-y-3">
          {visibleVouchers.map((v) => (
            <VoucherRow
              key={v.id}
              v={v}
              actions={['claim', 'settle']}
              onDone={refreshAll}
              disabled={settleAllBusy}
              requirePatientMatch
              staffNote
            />
          ))}
        </div>
      </section>
    </div>
  );
}
