'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import useSWR from 'swr';

import { formatUsdc, toAmountInput, toBaseUnits } from '@/lib/amounts';
import { monthlyEarnings, summariseDailyEarnings, summariseEarnings } from '@/lib/clinic-earnings';
import { useNow } from '@/lib/hooks/useNow';
import { useSyncExternalStore } from 'react';
import { trackEvent } from '@/lib/analytics';
import { settleableVouchers } from '@/lib/batch-settle';
import type { Service, VoucherStatus } from '@/lib/api';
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
import type { VoucherAdvancedFilterKey } from '@/components/my-vouchers/VoucherAdvancedFilters';
import {
  loadClinicFormDraft,
  saveClinicFormDraft,
  type ClinicFormDraft,
} from '@/lib/clinic-form-draft';
import { useToast } from '@/components/Toast';
import { ExplorerLink } from '@/components/ui';
import { useLocaleContext } from '@/i18n/LocaleContext';

export type Standing = ProviderStanding | 'Unregistered' | null;

export const STANDING_TEXT: Record<Exclude<Standing, null>, string> = {
  Unregistered: 'This wallet is not registered as a clinic yet. Register below.',
  Pending:
    'Registered and awaiting verification. An administrator must verify this clinic before it can list services or receive vouchers.',
  Active: 'This clinic is verified and can receive vouchers.',
  Suspended:
    'This clinic is suspended. It cannot list services, receive new vouchers or claim funded ones. Contact the administrator.',
};

const subscribeToTimeZone = () => () => {};
const getBrowserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const getServerTimeZone = (): null => null;

const NO_ADVANCED_FILTERS: Record<VoucherAdvancedFilterKey, string> = {
  fromDate: '',
  toDate: '',
  minAmount: '',
  maxAmount: '',
  serviceCode: '',
};

const EMPTY_CLINIC_FORM: ClinicFormDraft = {
  name: '',
  country: '',
  code: '',
  label: '',
  price: '',
};

export function useClinicDesk() {
  const router = useRouter();
  const { address, signTransaction, connect } = useWallet();
  const { t, locale } = useLocaleContext();

  const [busy, setBusy] = useState(false);
  const toast = useToast();

  // The clinic and service forms, restored for the connected wallet and saved
  // on this device as they are typed.
  const [form, setForm] = useState(EMPTY_CLINIC_FORM);
  const [draftSaved, setDraftSaved] = useState(true);
  const [formWallet, setFormWallet] = useState<string | null>(null);
  if (formWallet !== address) {
    setFormWallet(address);
    setForm((address && loadClinicFormDraft(address)) || EMPTY_CLINIC_FORM);
  }
  const { name, country, code, label, price } = form;
  function updateForm(change: Partial<ClinicFormDraft>) {
    const next = { ...form, ...change };
    setForm(next);
    if (address) setDraftSaved(saveClinicFormDraft(address, next));
  }
  const [editingCode, setEditingCode] = useState<number | null>(null);

  const [statusFilter, setStatusFilter] = useState<VoucherStatus | null>(null);
  const [search, setSearch] = useState('');
  const [advanced, setAdvanced] = useState(NO_ADVANCED_FILTERS);
  const [settleAllBusy, setSettleAllBusy] = useState(false);
  const [settleProgress, setSettleProgress] = useState<{
    done: number;
    total: number;
    currentId: string;
  } | null>(null);
  const [capacityDraft, setCapacityDraft] = useState('');
  const [scheduledCode, setScheduledCode] = useState('');
  const [scheduledPrice, setScheduledPrice] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [settleSummary, setSettleSummary] = useState<{
    settled: string[];
    failed: { id: string; error: string }[];
  } | null>(null);

  const { data: chainStanding, mutate: mutateStatus } = useSWR(
    address ? ['provider-standing', address] : null,
    async () => {
      try {
        return (await registry.providerStatus(address!)) ?? ('Unregistered' as const);
      } catch {
        return 'Unregistered' as const;
      }
    },
  );

  const { provider, mutate: refreshProvider } = useProvider(address);
  const {
    stats,
    error: statsError,
    mutate: refreshStats,
  } = useProviderStats(address);

  const {
    vouchers: earningsVouchers,
    isLoading: loadingEarnings,
    error: earningsError,
    mutate: refreshEarnings,
  } = useProviderVouchers(address);
  const {
    receipts: earningsReceipts,
    error: receiptsError,
    isLoading: receiptsLoading,
    mutate: mutateEarningsReceipts,
  } = useProviderReceipts(address);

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

  const { vouchers, mutate: mutateVouchers } = useVouchers(
    address ? { provider: address } : null,
  );

  useLiveUpdates();

  const standing: Standing =
    chainStanding !== undefined
      ? chainStanding
      : provider
        ? provider.status
        : null;

  // Capacity (#284): the contract's declared maximum and the clinic's own
  // open-voucher count, both read on chain so the desk and a funder agree.
  const registered = standing !== null && standing !== 'Unregistered';
  const { data: capacity, mutate: mutateCapacity } = useSWR(
    address && registered ? ['registry:capacity', address] : null,
    () => registry.capacity(address!),
  );
  const { data: exposure, mutate: mutateExposure } = useSWR(
    address && registered ? ['voucher:exposure', address] : null,
    () => protocol.exposure(address!),
  );
  const outstanding = exposure?.vouchers ?? null;
  const full =
    capacity !== undefined &&
    capacity > 0 &&
    outstanding !== null &&
    outstanding >= capacity;

  function refreshAll() {
    void mutateCapacity();
    void mutateExposure();
    void refreshProvider();
    void refreshStats();
    void refreshEarnings();
    void mutateEarningsReceipts();
    void mutateVouchers();
    void mutateStatus();
  }

  async function submit(fn: () => Promise<{ hash: string }>, table = REGISTRY_ERRORS) {
    if (!address) return void connect();
    setBusy(true);
    try {
      const res = await fn();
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

  const settleable = useMemo(() => settleableVouchers(vouchers), [vouchers]);

  async function settleAll() {
    if (!address || settleable.length === 0) return;
    setSettleAllBusy(true);
    setSettleSummary(null);
    setSettleProgress({ done: 0, total: settleable.length, currentId: settleable[0]!.id });

    try {
      const res = await protocol.settleMany(
        address,
        settleable.map((v) => v.id),
        signTransaction,
        (done, total, currentId) => {
          setSettleProgress({ done, total, currentId });
        },
      );
      res.settled.forEach(() => trackEvent('voucher_settled'));
      refreshAll();
      const failed = res.failed.map((f) => ({
        id: f.id,
        error: humaniseError(f.error, undefined, locale),
      }));
      // The summary on the desk lists what was paid and what was not.
      setSettleSummary({ settled: res.settled, failed });
    } catch (err) {
      toast.error(humaniseError(err, undefined, locale));
    } finally {
      setSettleAllBusy(false);
      setSettleProgress(null);
    }
  }

  function edit(s: Service) {
    setEditingCode(s.code);
    updateForm({
      code: String(s.code),
      label: s.label,
      price: toAmountInput(s.price),
    });
  }

  function resetServiceForm() {
    setEditingCode(null);
    updateForm({ code: '', label: '', price: '' });
  }

  function resetRegistrationForm() {
    updateForm({ name: '', country: '' });
  }

  async function setCapacity() {
    if (!address) return;
    const maxOutstanding = Number(capacityDraft);
    if (!Number.isInteger(maxOutstanding) || maxOutstanding < 0) return;
    await submit(() => registry.setCapacity(address, maxOutstanding, signTransaction!));
  }

  async function schedulePrice() {
    if (!address || !scheduledCode || !scheduledPrice || !scheduledAt) return;
    const effectiveAt = Math.floor(new Date(scheduledAt).getTime() / 1000);
    if (!Number.isFinite(effectiveAt) || effectiveAt - Math.floor(Date.now() / 1000) < 86_400) {
      toast.error(t('clinic.priceNoticeError'));
      return;
    }
    await submit(() =>
      registry.scheduleServicePrice(
        address,
        Number(scheduledCode),
        toBaseUnits(scheduledPrice),
        effectiveAt,
        signTransaction!,
      ),
    );
  }

  const counts = statusCounts(vouchers);
  const statusTabs = VOUCHER_STATUSES.filter(
    (s) => counts[s] > 0 || s === statusFilter,
  );
  const visibleVouchers = filterVouchers(vouchers, {
    status: statusFilter,
    clinic: null,
    search,
    ...advanced,
    serviceCode: advanced.serviceCode ? Number(advanced.serviceCode) : null,
  });
  const filtering =
    statusFilter !== null ||
    search.trim() !== '' ||
    Object.values(advanced).some(Boolean);
  const advancedFilters = {
    ...advanced,
    services: serviceOptions(vouchers),
    onChange: (key: VoucherAdvancedFilterKey, value: string) =>
      setAdvanced((current) => ({ ...current, [key]: value })),
  };

  function clearFilters() {
    setStatusFilter(null);
    setSearch('');
    setAdvanced(NO_ADVANCED_FILTERS);
  }

  return {
    router,
    address,
    signTransaction,
    connect,
    t,
    locale,
    busy,
    name,
    setName: (value: string) => updateForm({ name: value }),
    country,
    setCountry: (value: string) => updateForm({ country: value }),
    code,
    setCode: (value: string) => updateForm({ code: value }),
    label,
    setLabel: (value: string) => updateForm({ label: value }),
    price,
    setPrice: (value: string) => updateForm({ price: value }),
    editingCode,
    statusFilter,
    setStatusFilter,
    search,
    setSearch,
    settleAllBusy,
    settleProgress,
    settleSummary,
    provider,
    stats,
    statsError,
    earningsReceipts,
    receiptsError,
    receiptsLoading,
    now,
    timeZone,
    dailyEarnings,
    formatUsdc,
    earningsVouchers,
    loadingEarnings,
    earningsError,
    earnings,
    months,
    vouchers,
    visibleVouchers,
    standing,
    capacity,
    outstanding,
    full,
    refreshAll,
    submit,
    settleable,
    settleAll,
    edit,
    resetServiceForm,
    resetRegistrationForm,
    draftSaved,
    counts,
    statusTabs,
    filtering,
    advancedFilters,
    clearFilters,
  };
}
