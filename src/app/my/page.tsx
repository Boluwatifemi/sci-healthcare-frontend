'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Voucher } from '@sci-healthcare/client';

import { formatDate, formatUsdc, shortAddress } from '@/lib/amounts';
import { api } from '@/lib/api';
import { trackEvent } from '@/lib/analytics';
import {
  beneficiaryRef,
  localIdentity,
  parsePatientBackup,
  serialisePatientBackup,
} from '@/lib/beneficiary';
import { humaniseError } from '@/lib/errors';
import { SCOPE_KEYS, type PresetFilters } from '@/lib/filter-presets';
import {
  buildReceiptCsvRows,
  buildVoucherCsvRows,
  downloadCsv,
} from '@/lib/csv';
import { getStaffNotes } from '@/lib/staff-notes';
import {
  invalidateVouchers,
  useFunderImpact,
  useLiveUpdates,
  useBeneficiaryWallet,
  useProviders,
  useVouchers,
} from '@/lib/hooks';
import { voucher as protocol } from '@/lib/protocol';
import { useSavedIdentity } from '@/lib/useSavedIdentity';
import {
  DEFAULT_SORT,
  SORT_LABELS,
  clinicOptions,
  filterVouchers,
  parseSort,
  parseStatus,
  serviceOptions,
  sortVouchers,
  type VoucherSort,
} from '@/lib/voucher-filters';
import { groupVouchersByPatient } from '@/lib/voucher-groups';
import {
  EMPTY_VOUCHER_FOLDERS,
  readVoucherFolders,
  writeVoucherFolders,
  type VoucherFolderData,
} from '@/lib/voucher-folders';
import { useWallet } from '@/lib/wallet';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { ShareReceiptButton } from '@/components/ShareReceiptButton';
import { SavedPatientControls } from '@/components/SavedPatientControls';
import { FilterPresets } from '@/components/FilterPresets';
import { SecretKeyInput } from '@/components/SecretKeyInput';
import { RecentVouchers } from '@/components/RecentVouchers';
import { SkeletonCard } from '@/components/Skeleton';
import { VoucherRecommendations } from '@/components/VoucherRecommendations';
import { ExpiryReminders } from '@/components/ExpiryReminders';
import { TestUsdc } from '@/components/TestUsdc';
import {
  PatientCareHistory,
  VoucherFolderControls,
} from '@/components/my-vouchers';
import { VoucherRow } from '@/components/VoucherRow';
import { FunderAnalytics } from '@/components/my-vouchers/FunderAnalytics';
import { VoucherFilterBar } from '@/components/my-vouchers/VoucherFilterBar';
import { Alert, Button, Card, Empty, Field, StatusBadge } from '@/components/ui';

function ImpactMetric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
        {label}
      </dt>
      <dd className="mt-1 text-lg font-semibold text-[var(--color-ink)]">
        {value}
      </dd>
    </div>
  );
}

export default function MyPage() {
  const { address, signTransaction, connect } = useWallet();
  const { t, locale } = useLocaleContext();
  useLiveUpdates();

  const [query, setQuery] = useState('');
  const queryRef = useRef('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const selectVisibleRef = useRef<HTMLInputElement>(null);
  const [folderState, setFolderState] = useState<{
    funder: string | null;
    data: VoucherFolderData;
  }>({ funder: null, data: EMPTY_VOUCHER_FOLDERS });
  const [folderSelection, setFolderSelection] = useState<{
    funder: string | null;
    folder: string | null;
  }>({ funder: null, folder: null });
  const [folderErrorState, setFolderErrorState] = useState<{
    funder: string | null;
    message: string | null;
  }>({ funder: null, message: null });
  const [showAnalytics, setShowAnalytics] = useState(false);

  useEffect(() => {
    const sync = () => {
      const next = window.location.search.replace(/^\?/, '');
      queryRef.current = next;
      setQuery(next);
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const searchParams = useMemo(() => new URLSearchParams(query), [query]);
  const statusFilter = parseStatus(searchParams.get('status'));
  const clinicFilter = searchParams.get('clinic');
  const sort = parseSort(searchParams.get('sort'));
  const fromDate = searchParams.get('fromDate') ?? '';
  const toDate = searchParams.get('toDate') ?? '';
  const minAmount = searchParams.get('minAmount') ?? '';
  const maxAmount = searchParams.get('maxAmount') ?? '';
  const serviceParam = searchParams.get('serviceCode') ?? '';
  const serviceFilter =
    /^\d+$/.test(serviceParam) ? Number(serviceParam) : null;
  const serviceValue = serviceFilter === null ? '' : String(serviceFilter);

  const saved = useSavedIdentity();
  // null until the user types, so the saved values show through.
  const [identifierDraft, setIdentifier] = useState<string | null>(null);
  const [secretDraft, setSecret] = useState<string | null>(null);
  const identifier = identifierDraft ?? saved.identifier;
  const secret = secretDraft ?? saved.key;

  // The saved identity is HMAC'd locally so a voucher's beneficiaryRef can be
  // matched to it without asking the API who the patient is. Null means there
  // is nothing usable saved, and the list stays flat.
  const [savedMatch, setSavedMatch] = useState<{
    identifier: string;
    key: string;
    ref: string;
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const identifier = saved.identifier.trim();
    const key = saved.key;
    if (!identifier || key.length < 32) return;
    beneficiaryRef(identifier, key)
      .then((ref) => {
        if (!cancelled) setSavedMatch({ identifier, key, ref });
      })
      .catch(() => {
        // Malformed saved values: the flat list is a fine fallback, and the
        // history form reports the problem when the user asks for it.
      });
    return () => {
      cancelled = true;
    };
  }, [saved.identifier, saved.key]);
  // A result from a previous identity is ignored rather than cleared in the
  // effect, which would be a synchronous setState during render.
  const savedRef =
    savedMatch &&
    savedMatch.identifier === saved.identifier.trim() &&
    savedMatch.key === saved.key
      ? savedMatch.ref
      : null;

  const [activeRef, setActiveRef] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  const [backupAccepted, setBackupAccepted] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupQr, setBackupQr] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Batch refunding state (#45)
  const [batchRefunding, setBatchRefunding] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    currentId: string;
  } | null>(null);
  const [batchSummary, setBatchSummary] = useState<{
    succeeded: string[];
    failed: { id: string; error: string }[];
  } | null>(null);

  // SWR cached reads (#63)
  const {
    vouchers: walletFunded,
    error: fundedError,
    isLoading: fundedLoading,
    mutate: mutateFunded,
  } = useVouchers(address ? { funder: address } : null);
  const {
    impact,
    error: impactError,
    isLoading: impactLoading,
  } = useFunderImpact(address);

  const { providers } = useProviders();

  const {
    vouchers: refVouchers,
    receipts,
    totalSpendDisplay: spend,
    error: walletError,
    isLoading: walletLoading,
  } = useBeneficiaryWallet(activeRef);

  const providerMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of providers) {
      map.set(p.address, p.name);
    }
    return map;
  }, [providers]);

  // Combine wallet vouchers with any looked-up beneficiary history vouchers
  const seenIds = new Set(walletFunded.map((v) => v.id));
  const funded = [
    ...walletFunded,
    ...refVouchers.filter((v) => !seenIds.has(v.id)),
  ];
  const activePatientVouchers = refVouchers.filter(
    (voucher) => voucher.status !== 'Settled' && voucher.status !== 'Refunded',
  );

  const statusChoices = useMemo(
    () => Array.from(new Set(funded.map((v) => v.status))).sort(),
    [funded],
  );
  const serviceChoices = useMemo(() => {
    const options = serviceOptions(funded);
    if (
      serviceFilter !== null &&
      !options.some((service) => service.code === serviceFilter)
    ) {
      options.push({
        code: serviceFilter,
        label: `Service ${serviceFilter}`,
      });
    }
    return options;
  }, [funded, serviceFilter]);

  const clinics = clinicOptions(funded);
  const clinicChoices = useMemo(
    () =>
      clinicFilter && !clinics.some((c) => c.address === clinicFilter)
        ? [
            ...clinics,
            { address: clinicFilter, name: shortAddress(clinicFilter, 6) },
          ]
        : clinics,
    [clinics, clinicFilter],
  );
  const visible = sortVouchers(
    filterVouchers(funded, {
      status: statusFilter,
      clinic: clinicFilter,
      fromDate,
      toDate,
      minAmount,
      maxAmount,
      serviceCode: serviceFilter,
    }),
    sort,
  );
  const folderData =
    folderState.funder === address
      ? folderState.data
      : address
        ? readVoucherFolders(address)
        : EMPTY_VOUCHER_FOLDERS;
  const activeFolder =
    folderSelection.funder === address ? folderSelection.folder : null;
  const folderError =
    folderErrorState.funder === address ? folderErrorState.message : null;
  const folderVisible =
    activeFolder === null
      ? visible
      : visible.filter(
          (voucher) =>
            (folderData.assignments[voucher.id] ?? '') === activeFolder,
        );

  function setActiveFolder(folder: string | null) {
    setFolderSelection({ funder: address ?? null, folder });
  }

  function setFolderError(message: string | null) {
    setFolderErrorState({ funder: address ?? null, message });
  }

  function saveFolderData(next: VoucherFolderData): boolean {
    if (!address || !writeVoucherFolders(address, next)) {
      setFolderError('Could not save your folders in this browser.');
      return false;
    }
    setFolderState({ funder: address, data: next });
    setFolderError(null);
    return true;
  }

  function createFolder(value: string): boolean {
    const name = value.trim();
    if (!name || name.length > 40) {
      setFolderError('Enter a folder name up to 40 characters long.');
      return false;
    }
    if (
      folderData.folders.some(
        (folder) => folder.toLowerCase() === name.toLowerCase(),
      )
    ) {
      setFolderError('A folder with that name already exists.');
      return false;
    }
    return saveFolderData({
      ...folderData,
      folders: [...folderData.folders, name],
    });
  }

  function moveVoucherToFolder(voucherId: string, folder: string | null) {
    if (folder !== null && !folderData.folders.includes(folder)) return;
    const assignments = { ...folderData.assignments };
    if (folder) assignments[voucherId] = folder;
    else delete assignments[voucherId];
    saveFolderData({ ...folderData, assignments });
  }

  function deleteFolder(name: string) {
    const assignments = Object.fromEntries(
      Object.entries(folderData.assignments).filter(
        ([, folder]) => folder !== name,
      ),
    );
    if (
      saveFolderData({
        folders: folderData.folders.filter((folder) => folder !== name),
        assignments,
      }) &&
      activeFolder === name
    ) {
      setActiveFolder(null);
    }
  }

  // Group by the patient saved on this device. Without one, every row would
  // sit under "Unknown patients", so the flat list is clearer.
  const groups = savedRef
    ? groupVouchersByPatient(folderVisible, [
        { name: saved.identifier, ref: savedRef },
      ])
    : null;
  const filtered =
    statusFilter !== null ||
    Boolean(clinicFilter) ||
    Boolean(fromDate || toDate || minAmount || maxAmount || serviceFilter !== null);
  const isDefaultView =
    !filtered && sort === DEFAULT_SORT && activeFolder === null;

  function writeParams(update: (params: URLSearchParams) => void) {
    const params = new URLSearchParams(queryRef.current);
    update(params);
    const next = params.toString();
    queryRef.current = next;
    setQuery(next);
    window.history.replaceState(
      window.history.state,
      '',
      next ? `${window.location.pathname}?${next}` : window.location.pathname,
    );
  }

  function setParam(
    key:
      | 'status'
      | 'clinic'
      | 'sort'
      | 'fromDate'
      | 'toDate'
      | 'minAmount'
      | 'maxAmount'
      | 'serviceCode',
    value: string,
  ) {
    writeParams((params) => {
      if (!value || (key === 'sort' && value === DEFAULT_SORT))
        params.delete(key);
      else params.set(key, value);
    });
  }

  function applyPreset(filters: PresetFilters) {
    writeParams((params) => {
      for (const key of SCOPE_KEYS['my-vouchers']) {
        if (filters[key]) params.set(key, filters[key]);
        else params.delete(key);
      }
    });
  }

  function resetFilters() {
    writeParams((params) => {
      params.delete('status');
      params.delete('clinic');
      params.delete('sort');
      params.delete('fromDate');
      params.delete('toDate');
      params.delete('minAmount');
      params.delete('maxAmount');
      params.delete('serviceCode');
    });
  }

  const refundable = funded.filter((v) => v.isRefundable);
  const selectedVouchers = funded.filter((v) => selectedIds.has(v.id));
  const selectedRefundable = selectedVouchers.filter((v) => v.isRefundable);
  const allVisibleSelected =
    folderVisible.length > 0 &&
    folderVisible.every((v) => selectedIds.has(v.id));

  function toggleVisibleSelection(checked: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const v of folderVisible) {
        if (checked) next.add(v.id);
        else next.delete(v.id);
      }
      return next;
    });
  }

  function toggleVoucherSelection(id: string, checked: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function clearSelected(idsToRemove: string[]) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of idsToRemove) next.delete(id);
      return next;
    });
  }

  async function handleRefund(vouchersToRefund: typeof funded) {
    if (!address) return void connect();
    const toRefund = vouchersToRefund.filter((v) => v.isRefundable);
    if (toRefund.length === 0) return;

    setBatchRefunding(true);
    setBatchSummary(null);
    try {
      const result = await protocol.refundMany(
        address,
        toRefund.map((v) => v.id),
        signTransaction,
        (current, total, currentId) => {
          setBatchProgress({ current, total, currentId });
        },
      );
      for (const id of result.refunded) {
        trackEvent('voucher_refunded');
        void invalidateVouchers(id);
      }
      const succeeded = result.refunded;
      const failed = result.failed.map(({ id, error }) => ({
        id,
        error: humaniseError(error),
      }));
      setBatchSummary({ succeeded, failed });
      setSelectedIds((previous) => {
        const next = new Set(previous);
        for (const id of succeeded) next.delete(id);
        return next;
      });
    } finally {
      setBatchProgress(null);
      setBatchRefunding(false);
      void mutateFunded();
    }
  }

  function downloadSelectedVouchersCsv() {
    if (selectedVouchers.length === 0) return;
    downloadCsv(
      'selected-vouchers.csv',
      buildVoucherCsvRows(
        selectedVouchers,
        providerMap,
        window.location.origin,
        getStaffNotes(),
      ),
    );
  }

  async function loadHistory() {
    setError(null);
    try {
      const ref = await beneficiaryRef(identifier, secret);
      await localIdentity.save(
        saved.selectedNickname || 'Saved patient',
        identifier,
        secret,
      );
      setActiveRef(ref);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load history');
    }
  }

  async function downloadFundedVouchersCsv() {
    if (!address) return;

    const all: typeof walletFunded = [];
    const seen = new Set<string>();
    let offset = 0;
    let total = 0;

    while (true) {
      const page = await api.vouchers({ funder: address, limit: 100, offset });
      const unique = page.vouchers.filter((voucher) => {
        if (seen.has(voucher.id)) return false;
        seen.add(voucher.id);
        return true;
      });
      if (unique.length === 0) break;
      all.push(...unique);
      offset += page.vouchers.length;
      // Cursor-paged responses omit the total; a short page is the end.
      if (page.total === undefined) {
        if (page.vouchers.length < 100) break;
      } else {
        total = page.total;
        if (offset >= total) break;
      }
    }

    downloadCsv(
      'funded-vouchers.csv',
      buildVoucherCsvRows(
        all,
        providerMap,
        window.location.origin,
        getStaffNotes(),
      ),
    );
  }

  async function downloadCareHistoryCsv() {
    if (!activeRef) return;

    const all: typeof receipts = [];
    const seen = new Set<string>();
    let offset = 0;
    let total = 0;

    while (true) {
      const page = await api.receipts(activeRef, { limit: 100, offset });
      const unique = page.receipts.filter((receipt) => {
        if (seen.has(receipt.voucherId)) return false;
        seen.add(receipt.voucherId);
        return true;
      });
      if (unique.length === 0) break;
      all.push(...unique);
      total = page.total;
      offset += page.receipts.length;
      if (offset >= total) break;
    }

    downloadCsv('care-history.csv', buildReceiptCsvRows(all, providerMap));
  }

  async function applyImportedPatient(input: string | File | unknown) {
    setImportError(null);
    try {
      const patient = await parsePatientBackup(input);
      // Saved into the same store as every other saved patient, and
      // selected, so it appears in the patient picker straight away.
      if (
        !(await localIdentity.save(
          patient.nickname,
          patient.identifier,
          patient.key,
        ))
      ) {
        throw new Error(
          'This device could not save the patient. Is storage blocked?',
        );
      }
      await localIdentity.select(patient.nickname);
      setIdentifier(patient.identifier);
      setSecret(patient.key);
      setError(null);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'That patient backup is invalid.',
      );
    }
  }

  const patientBackup = useMemo(() => {
    if (!identifier || !secret) return '';
    try {
      return serialisePatientBackup({
        nickname: saved.selectedNickname || undefined,
        identifier,
        key: secret,
        createdAt: new Date().toISOString(),
      });
    } catch {
      return '';
    }
  }, [identifier, secret, saved.selectedNickname]);

  function downloadPatientBackup() {
    if (!identifier || !secret) return;

    const fileName = `${
      (identifier || 'patient')
        .trim()
        .replace(/\s+/g, '-')
        .replace(/[^a-zA-Z0-9._-]/g, '') || 'patient'
    }-backup.json`;
    const payload = serialisePatientBackup({
      nickname: saved.selectedNickname || undefined,
      identifier,
      key: secret,
      createdAt: new Date().toISOString(),
    });
    const blob = new Blob([payload], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function renderPatientQr() {
    if (!identifier || !secret) return;

    setBackupBusy(true);
    setBackupError(null);
    try {
      const payload = serialisePatientBackup({
        nickname: saved.selectedNickname || undefined,
        identifier,
        key: secret,
        createdAt: new Date().toISOString(),
      });
      // QR generation is optional; keep it out of the initial dashboard bundle.
      const { default: QRCode } = await import('qrcode');
      const value = await QRCode.toDataURL(payload, {
        width: 300,
        margin: 1,
        color: { dark: '#111827', light: '#ffffff' },
        errorCorrectionLevel: 'M',
      });
      setBackupQr(value);
    } catch {
      setBackupError('Unable to render the QR code for this backup.');
    } finally {
      setBackupBusy(false);
    }
  }

  useEffect(() => {
    if (!qrOpen) return;

    let cancelled = false;
    let controls: { stop: () => void | Promise<void> } | undefined;
    let cameraElement: HTMLVideoElement | null = null;

    const start = async () => {
      setQrBusy(true);
      try {
        // Load the camera decoder only after the user opens the scanner.
        const { BrowserQRCodeReader } = await import('@zxing/browser');
        if (cancelled) return;
        const devices = await BrowserQRCodeReader.listVideoInputDevices();
        if (cancelled) return;
        const device = devices[0];
        if (!device) {
          throw new Error('No camera is available on this device.');
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const reader = new BrowserQRCodeReader();
        cameraElement = videoRef.current;
        if (!cameraElement) {
          throw new Error('Unable to open the QR scanner.');
        }
        cameraElement.srcObject = stream;
        await cameraElement.play();

        controls = await reader.decodeFromVideoDevice(
          device.deviceId,
          cameraElement,
          async (result, error) => {
            if (cancelled) return;
            if (result) {
              const text = result.getText();
              setQrBusy(false);
              setQrOpen(false);
              await applyImportedPatient(text);
            } else if (
              error &&
              !/NotFoundException|NoCodeFound/.test(String(error))
            ) {
              setQrBusy(false);
              setQrOpen(false);
              setImportError(
                'Could not read that QR code. Try another angle or import the JSON backup file instead.',
              );
            }
          },
        );
        if (cancelled) void controls.stop();
      } catch (err) {
        if (!cancelled) {
          setQrBusy(false);
          setQrOpen(false);
          setImportError(
            err instanceof Error
              ? err.message
              : 'Unable to open the QR scanner.',
          );
        }
      }
    };

    void start();
    return () => {
      cancelled = true;
      void controls?.stop();
      const stream = cameraElement?.srcObject as MediaStream | null;
      stream?.getTracks().forEach((track) => track.stop());
      if (cameraElement) cameraElement.srcObject = null;
    };
  }, [qrOpen]);

  const historyError = error || walletError;

  // Batch selection wraps every row, whether the list is grouped by patient or
  // flat, so the two renderings cannot drift apart.
  const renderVoucherRow = (v: (typeof visible)[number]) => (
    <div
      key={v.id}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData('text/plain', v.id);
        event.dataTransfer.effectAllowed = 'move';
      }}
      className="flex items-start gap-3"
    >
      <label className="inline-flex min-h-11 shrink-0 items-center">
        <input
          type="checkbox"
          checked={selectedIds.has(v.id)}
          disabled={batchRefunding}
          onChange={(event) =>
            toggleVoucherSelection(v.id, event.target.checked)
          }
          aria-label={t('my.selectVoucher', { id: v.id })}
          className="h-4 w-4 rounded border-[var(--color-line)]"
        />
      </label>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex justify-end">
          <label className="sr-only" htmlFor={`voucher-folder-${v.id}`}>
            Move voucher #{v.id} to folder
          </label>
          <select
            id={`voucher-folder-${v.id}`}
            value={folderData.assignments[v.id] ?? ''}
            onChange={(event) =>
              moveVoucherToFolder(v.id, event.target.value || null)
            }
            className="min-h-11 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-xs"
          >
            <option value="">Uncategorized</option>
            {folderData.folders.map((folder) => (
              <option key={folder} value={folder}>
                {folder}
              </option>
            ))}
          </select>
        </div>
        <VoucherRow
          v={v}
          actions={['dispute', 'refund', 'settle']}
          onDone={() => void mutateFunded()}
        />
      </div>
    </div>
  );

  return (
    <div className="space-y-8">
      <TestUsdc />
      <RecentVouchers />
      <VoucherRecommendations providers={providers} vouchers={walletFunded} />

      {address && (
        <section
          aria-labelledby="funder-impact-title"
          className="space-y-3"
        >
          <h2
            id="funder-impact-title"
            className="text-lg font-semibold tracking-tight"
          >
            {t('funderImpact.title')}
          </h2>
          {impact && (
            <Card className="space-y-3 p-4">
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <ImpactMetric
                  label={t('funderImpact.vouchersFunded')}
                  value={impact.voucherCount.toLocaleString(locale)}
                />
                <ImpactMetric
                  label={t('funderImpact.careDelivered')}
                  value={impact.careDelivered.toLocaleString(locale)}
                />
                <ImpactMetric
                  label={t('funderImpact.amountSettled')}
                  value={`$${formatUsdc(impact.settledAmount, locale)} USDC`}
                />
                <ImpactMetric
                  label={t('funderImpact.amountRefunded')}
                  value={`$${formatUsdc(impact.refundedAmount, locale)} USDC`}
                />
              </dl>
              <p className="text-xs text-[var(--color-ink-soft)]">
                {t('funderImpact.cachedAt', {
                  date: formatDate(impact.updatedAt, locale),
                })}
              </p>
              {impactError && (
                <Alert kind="info">
                  {t('funderImpact.offlineCached', { error: impactError })}
                </Alert>
              )}
            </Card>
          )}
          {!impact && impactLoading && (
            <p role="status" className="text-sm text-[var(--color-ink-soft)]">
              {t('common.loading')}
            </p>
          )}
          {!impact && impactError && <Alert>{impactError}</Alert>}
        </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold tracking-tight">
            Vouchers I funded
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            {address && (
              <Button
                variant="ghost"
                aria-expanded={showAnalytics}
                aria-controls="funder-analytics-panel"
                onClick={() => setShowAnalytics((visible) => !visible)}
              >
                {showAnalytics ? 'Hide analytics' : 'View analytics'}
              </Button>
            )}
            <Link
              href="/my/transactions"
              className="inline-flex items-center rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-4 py-2 text-sm font-medium text-[var(--color-ink)] transition hover:bg-[var(--color-canvas)]"
            >
              Transaction history
            </Link>
            <Link
              href="/recurring"
              className="inline-flex items-center rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-4 py-2 text-sm font-medium text-[var(--color-ink)] transition hover:bg-[var(--color-canvas)]"
            >
              Recurring funding
            </Link>
            {/* Signed-in devices and recent activity (#537). */}
            <Link
              href="/my/security"
              className="inline-flex items-center rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-4 py-2 text-sm font-medium text-[var(--color-ink)] transition hover:bg-[var(--color-canvas)]"
            >
              Activity &amp; sessions
            </Link>
            {/* Bulk funding from a recipients file (#494). */}
            <Link
              href="/my/import"
              className="inline-flex items-center rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-4 py-2 text-sm font-medium text-[var(--color-ink)] transition hover:bg-[var(--color-canvas)]"
            >
              {t('nav.import')}
            </Link>
            {walletFunded.length > 0 && (
              <Button
                variant="ghost"
                onClick={() => void downloadFundedVouchersCsv()}
              >
                Download CSV
              </Button>
            )}
            {selectedVouchers.length > 0 && (
              <>
                <Button
                  variant="ghost"
                  disabled={batchRefunding}
                  onClick={downloadSelectedVouchersCsv}
                >
                  {t('my.exportSelected')}
                </Button>
                {selectedRefundable.length > 0 && (
                  <Button
                    variant="ghost"
                    disabled={batchRefunding}
                    onClick={() => void handleRefund(selectedRefundable)}
                  >
                    {batchRefunding
                      ? t('my.refundingCount', {
                          current: batchProgress?.current ?? 0,
                          total:
                            batchProgress?.total ?? selectedRefundable.length,
                        })
                      : t('my.refundSelected', {
                          count: selectedRefundable.length,
                        })}
                  </Button>
                )}
              </>
            )}
            {refundable.length > 0 && (
              <Button
                variant="ghost"
                disabled={batchRefunding}
                onClick={() => void handleRefund(refundable)}
              >
                {batchRefunding
                  ? t('my.refundingCount', {
                      current: batchProgress?.current ?? 0,
                      total: batchProgress?.total ?? refundable.length,
                    })
                  : t('my.refundAll', { count: refundable.length })}
              </Button>
            )}
          </div>
        </div>
        {selectedVouchers.length > 0 && (
          <p
            aria-live="polite"
            className="text-xs text-[var(--color-ink-soft)]"
          >
            {t('my.selectedCount', { count: selectedVouchers.length })}
          </p>
        )}
        {address && !fundedError && <ExpiryReminders vouchers={walletFunded} />}
        {batchProgress && (
          <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] p-3 text-sm">
            <div className="flex items-center justify-between text-xs text-[var(--color-ink-soft)]">
              <span>
                {t('my.refundingVoucher', { id: batchProgress.currentId })}
              </span>
              <span className="mono font-medium">
                {t('my.refundProgress', {
                  current: batchProgress.current,
                  total: batchProgress.total,
                })}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-line)]">
              <div
                className="h-full bg-[var(--color-brand)] transition-all duration-300"
                style={{
                  width: `${(batchProgress.current / batchProgress.total) * 100}%`,
                }}
              />
            </div>
          </div>
        )}
        {batchSummary && (
          <div className="space-y-2">
            {batchSummary.succeeded.length > 0 && (
              <Alert kind="success">
                {t('my.refundedSummary', {
                  count: batchSummary.succeeded.length,
                })}{' '}
                {batchSummary.succeeded.map((id) => `#${id}`).join(', ')}.
              </Alert>
            )}
            {batchSummary.failed.length > 0 && (
              <Alert>
                {t('my.refundFailedSummary', {
                  count: batchSummary.failed.length,
                })}{' '}
                {batchSummary.failed
                  .map((f) => `#${f.id} (${f.error})`)
                  .join(', ')}
                .
              </Alert>
            )}
          </div>
        )}
        {fundedError && <Alert>{fundedError}</Alert>}
        {!address && (
          <Empty>Connect a wallet to see vouchers you have funded.</Empty>
        )}
        {address && fundedLoading && funded.length === 0 && (
          <div className="space-y-3">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        )}

        {address && !fundedLoading && funded.length === 0 && (
          <Empty>No vouchers yet. Pick a clinic to fund care.</Empty>
        )}

        {funded.length > 0 && (
          <VoucherFolderControls
            folders={folderData.folders}
            counts={{
              all: funded.length,
              uncategorized: funded.filter(
                (voucher) => !folderData.assignments[voucher.id],
              ).length,
              folders: Object.fromEntries(
                folderData.folders.map((folder) => [
                  folder,
                  funded.filter(
                    (voucher) => folderData.assignments[voucher.id] === folder,
                  ).length,
                ]),
              ),
            }}
            activeFolder={activeFolder}
            error={folderError}
            onSelect={setActiveFolder}
            onCreate={createFolder}
            onDelete={deleteFolder}
            onDropVoucher={moveVoucherToFolder}
          />
        )}
        {funded.length > 0 && (
          <VoucherFilterBar
            statusFilter={statusFilter}
            clinicFilter={clinicFilter}
            sort={sort}
            statusChoices={statusChoices}
            clinicChoices={clinicChoices}
            serviceChoices={serviceChoices}
            fromDate={fromDate}
            toDate={toDate}
            minAmount={minAmount}
            maxAmount={maxAmount}
            serviceCode={serviceValue}
            sortLabels={SORT_LABELS}
            visibleCount={folderVisible.length}
            totalCount={funded.length}
            isDefaultView={isDefaultView}
            onParamChange={(key, value) => setParam(key, value)}
            onResetFilters={resetFilters}
          >
            <FilterPresets
              scope="my-vouchers"
              current={Object.fromEntries(searchParams)}
              onApply={applyPreset}
            />
          </VoucherFilterBar>
        )}
        {funded.length > 0 && folderVisible.length === 0 && (
          <Empty>
            No vouchers match these filters.{' '}
            <button
              type="button"
              onClick={resetFilters}
              className="font-medium underline underline-offset-2 hover:no-underline"
            >
              Clear filters
            </button>
          </Empty>
        )}
        <div className="space-y-3">
          {folderVisible.length > 0 && (
            <label className="inline-flex min-h-11 items-center gap-3 text-sm">
              <input
                ref={selectVisibleRef}
                type="checkbox"
                checked={allVisibleSelected}
                disabled={batchRefunding}
                onChange={(event) =>
                  toggleVisibleSelection(event.target.checked)
                }
                className="h-4 w-4 rounded border-[var(--color-line)]"
              />
              <span>
                {t('my.selectAllVisible', { count: folderVisible.length })}
              </span>
            </label>
          )}
          {groups ? (
            groups.map((group) => (
              <section key={group.ref ?? 'unknown'} className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-medium">
                    {group.name ?? 'Unknown patients'}
                  </h3>
                  <span className="text-xs text-[var(--color-ink-soft)]">
                    {group.vouchers.length} voucher
                    {group.vouchers.length === 1 ? '' : 's'}
                  </span>
                </div>
                {group.vouchers.map(renderVoucherRow)}
              </section>
            ))
          ) : (
            <div className="space-y-3">
              {folderVisible.map(renderVoucherRow)}
            </div>
          )}
        </div>
        {showAnalytics && address && (
          <div id="funder-analytics-panel">
            <FunderAnalytics address={address} />
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold tracking-tight">Care history</h2>
        <p className="text-sm text-[var(--color-ink-soft)]">
          Enter the patient reference and key used when funding. Both stay on
          this device; only a derived, opaque value is ever queried.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              await applyImportedPatient(file);
              e.target.value = '';
            }}
          />
          <Button variant="ghost" onClick={() => fileInputRef.current?.click()}>
            Import backup
          </Button>
          <Button variant="ghost" onClick={() => setQrOpen(true)}>
            Scan QR
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setBackupOpen(true);
              setBackupAccepted(false);
              setBackupError(null);
              setBackupQr(null);
            }}
          >
            Back up key
          </Button>
        </div>

        {importError && <Alert>{importError}</Alert>}

        {backupOpen && (
          <Card className="space-y-4 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-medium">Back up patient key</div>
              <Button
                variant="ghost"
                className="px-3 py-1.5 text-xs"
                onClick={() => {
                  setBackupOpen(false);
                  setBackupAccepted(false);
                  setBackupError(null);
                  setBackupQr(null);
                }}
              >
                Close
              </Button>
            </div>
            <Alert kind="info">
              Anyone who holds this patient reference and key can look up the
              patient&apos;s care history. Keep this backup in a private,
              encrypted place and do not email, text, or share it in a chat.
            </Alert>
            <label className="flex items-start gap-3 text-sm text-[var(--color-ink)]">
              <input
                type="checkbox"
                checked={backupAccepted}
                onChange={(e) => setBackupAccepted(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-[var(--color-line)]"
              />
              <span>
                I understand that this secret allows someone to view this
                patient&apos;s care history, and I will keep the backup secure.
              </span>
            </label>
            {backupAccepted && (
              <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-canvas)] p-3">
                <pre className="overflow-x-auto text-xs leading-6 break-words whitespace-pre-wrap text-[var(--color-ink)]">
                  {patientBackup ||
                    'No backup is available until the patient reference and key are entered.'}
                </pre>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                disabled={!backupAccepted || !identifier || !secret}
                onClick={downloadPatientBackup}
              >
                Download JSON
              </Button>
              <Button
                variant="ghost"
                disabled={!backupAccepted || !identifier || !secret}
                onClick={() => void renderPatientQr()}
              >
                Show QR code
              </Button>
            </div>
            {backupBusy && (
              <div className="text-xs text-[var(--color-ink-soft)]">
                Generating QR code…
              </div>
            )}
            {backupError && <Alert>{backupError}</Alert>}
            {backupQr && (
              <div className="flex justify-center">
                <Image
                  src={backupQr}
                  alt="Patient backup QR code"
                  width={224}
                  height={224}
                  unoptimized
                  className="h-56 w-56 rounded-lg border border-[var(--color-line)] bg-white p-2"
                />
              </div>
            )}
          </Card>
        )}

        {qrOpen && (
          <Card className="space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-medium">Scan patient QR code</div>
              <Button
                variant="ghost"
                className="px-3 py-1.5 text-xs"
                onClick={() => setQrOpen(false)}
              >
                Close
              </Button>
            </div>
            <video
              ref={videoRef}
              className="w-full rounded-lg border border-[var(--color-line)] bg-black"
              autoPlay
              muted
              playsInline
            />
            {qrBusy && (
              <div className="text-xs text-[var(--color-ink-soft)]">
                Scanning…
              </div>
            )}
          </Card>
        )}

        <Card className="space-y-3 p-5">
          <SavedPatientControls
            identifier={identifier}
            keyValue={secret}
            onSelect={(patient) => {
              setIdentifier(patient?.identifier ?? '');
              setSecret(patient?.key ?? '');
            }}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs tracking-wide text-[var(--color-ink-soft)] uppercase">
                Patient reference
              </span>
              <input
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
              />
            </label>
            <SecretKeyInput
              label="Secret key"
              value={secret}
              onChange={setSecret}
            />
          </div>
          {historyError && <Alert>{historyError}</Alert>}
          <Button onClick={() => void loadHistory()}>Look up history</Button>
        </Card>

        {activeRef && (
          <section aria-labelledby="health-wallet-heading" className="space-y-3">
            <h3
              id="health-wallet-heading"
              className="text-lg font-semibold tracking-tight"
            >
              Health wallet
            </h3>
            <p className="text-sm text-[var(--color-ink-soft)]">
              Your voucher and care history for this patient reference. The
              patient reference and key stay on this device.
            </p>
            <Card className="space-y-4 p-5">
              {walletLoading ? (
                <p role="status" className="text-sm text-[var(--color-ink-soft)]">
                  Loading health wallet…
                </p>
              ) : (
                <>
                  <dl className="grid gap-4 sm:grid-cols-3">
                    <div>
                      <dt className="text-xs uppercase text-[var(--color-ink-soft)]">
                        Active vouchers
                      </dt>
                      <dd className="mt-1 text-lg font-semibold">
                        {activePatientVouchers.length}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs uppercase text-[var(--color-ink-soft)]">
                        Care records
                      </dt>
                      <dd className="mt-1 text-lg font-semibold">
                        {receipts.length}
                      </dd>
                    </div>
                    {spend !== null && (
                      <div>
                        <dt className="text-xs uppercase text-[var(--color-ink-soft)]">
                          Total care funded
                        </dt>
                        <dd className="mono mt-1 text-lg font-semibold">
                          ${spend}
                        </dd>
                      </div>
                    )}
                  </dl>
                  {refVouchers.length > 0 ? (
                    <div className="space-y-2">
                      <h4 className="text-sm font-semibold">Voucher history</h4>
                      <ul className="max-h-96 divide-y divide-[var(--color-line)] overflow-y-auto border-y border-[var(--color-line)]">
                        {refVouchers.map((voucher) => (
                          <li
                            key={voucher.id}
                            className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0">
                              <Link
                                href={`/vouchers/${encodeURIComponent(voucher.id)}`}
                                className="font-medium underline underline-offset-2"
                              >
                                Voucher #{voucher.id}
                              </Link>
                              <p className="text-sm text-[var(--color-ink-soft)]">
                                {voucher.serviceLabel ??
                                  `Service ${voucher.serviceCode}`}
                                {' · '}
                                {voucher.provider.name}
                              </p>
                              <p className="text-xs text-[var(--color-ink-soft)]">
                                {formatDate(voucher.createdAt)}
                              </p>
                            </div>
                            <div className="flex items-center justify-between gap-3 sm:justify-end">
                              <span className="mono text-sm">
                                ${voucher.amountDisplay}
                              </span>
                              <StatusBadge status={voucher.status} />
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <Empty>No vouchers are linked to this patient reference.</Empty>
                  )}
                </>
              )}
            </Card>
          </section>
        )}

        {receipts.length > 0 && (
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Field label="Total care funded">${spend}</Field>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="ghost"
                  onClick={() => void downloadCareHistoryCsv()}
                >
                  Download CSV
                </Button>
                <Link
                  href="/my/print"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-ink)] transition hover:bg-[var(--color-canvas)]"
                >
                  <svg
                    aria-hidden="true"
                    className="h-4 w-4 text-[var(--color-ink-soft)]"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M6 9V2h12v7" />
                    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                    <path d="M6 14h12v8H6z" />
                  </svg>
                  Print care summary
                </Link>
              </div>
            </div>
            <ul className="mt-4 divide-y divide-[var(--color-line)]">
              {receipts.map((r) => (
                <li
                  key={r.voucherId}
                  className="flex justify-between py-3 text-sm"
                >
                  <div>
                    <div>{r.serviceLabel ?? `Service ${r.serviceCode}`}</div>
                    <div className="text-xs text-[var(--color-ink-soft)]">
                      {formatDate(r.settledAt)}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <div className="mono">${r.amountDisplay}</div>
                    <ShareReceiptButton
                      receipt={{
                        voucherId: r.voucherId,
                        service: r.serviceLabel ?? `Service ${r.serviceCode}`,
                        clinic: r.providerName ?? null,
                        amount: r.amountDisplay,
                        settledOn: formatDate(r.settledAt),
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

    </div>
  );
}
