'use client';

import { useMemo, useState } from 'react';
import useSWR from 'swr';

import { Alert, Button, Card, Empty, ExplorerLink } from '@/components/ui';
import { api, type Provider } from '@/lib/api';
import {
  BULK_VOUCHER_HEADERS,
  MAX_BULK_VOUCHERS,
  parseBulkVoucherCsv,
  validateBulkVoucherDraft,
  type BulkVoucherDraft,
} from '@/lib/bulk-vouchers';
import { formatUsdc, toBaseUnits } from '@/lib/amounts';
import { expiresAtFromDate } from '@/lib/expiry';
import { humaniseError, VOUCHER_ERRORS } from '@/lib/errors';
import { invalidateVouchers, useNow } from '@/lib/hooks';
import { voucher } from '@/lib/protocol';
import { explorerTx } from '@/lib/config';
import { downloadCsv } from '@/lib/csv';
import { useWallet } from '@/lib/wallet';

const PAGE_SIZE = 100;

async function loadActiveProviders(): Promise<Provider[]> {
  const providers: Provider[] = [];
  for (;;) {
    const page = await api.providers({
      status: 'Active',
      limit: PAGE_SIZE,
      offset: providers.length,
    });
    providers.push(...page.providers);
    if (page.providers.length < PAGE_SIZE || providers.length >= page.total) {
      return providers;
    }
  }
}

function emptyDraft(): BulkVoucherDraft {
  return {
    beneficiaryRef: '',
    provider: '',
    serviceCode: '',
    amount: '',
    expiresAt: '',
  };
}

type CreatedVoucher = {
  row: number;
  id: string | null;
  hash: string;
};

type BatchResult = {
  created: CreatedVoucher[];
  failed: { row: number; message: string } | null;
  skipped: number;
};

export default function BulkVouchersPage() {
  const { address, signTransaction, connect } = useWallet();
  const {
    data: providers = [],
    error: providerError,
    isLoading: providersLoading,
  } = useSWR(['bulk-active-providers'], loadActiveProviders);
  const [rows, setRows] = useState<BulkVoucherDraft[]>([emptyDraft()]);
  const [step, setStep] = useState<'edit' | 'review' | 'results'>('edit');
  const [error, setError] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [fileBusy, setFileBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<BatchResult | null>(null);

  const now = useNow();
  const rowErrors = useMemo(
    () => rows.map((row) => validateBulkVoucherDraft(row, providers, now)),
    [now, providers, rows],
  );
  const canReview =
    rows.length > 0 && !providerError && rowErrors.every((message) => !message);
  const total = useMemo(
    () =>
      rows.reduce((sum, row) => {
        try {
          return sum + toBaseUnits(row.amount);
        } catch {
          return sum;
        }
      }, 0n),
    [rows],
  );

  function updateRow(index: number, patch: Partial<BulkVoucherDraft>) {
    setRows((current) =>
      current.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row,
      ),
    );
  }

  async function importCsv(file: File | undefined) {
    if (!file) return;
    setFileBusy(true);
    setError('');
    try {
      const parsed = parseBulkVoucherCsv(await file.text());
      setRows(parsed);
      setStep('edit');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setFileBusy(false);
    }
  }

  async function createBatch() {
    if (!address) {
      void connect();
      return;
    }
    if (!canReview) {
      setStep('edit');
      setError('Review and correct each invalid row before submitting.');
      return;
    }

    setBusy(true);
    setError('');
    setRefreshError('');
    setProgress(0);
    const created: CreatedVoucher[] = [];
    let failed: BatchResult['failed'] = null;

    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index]!;
      setProgress(index + 1);
      try {
        const rowError = validateBulkVoucherDraft(row, providers);
        if (rowError) throw new Error(rowError);
        const provider = providers.find(
          (item) => item.address === row.provider,
        );
        const serviceCode = Number(row.serviceCode);
        const service = provider?.services.find(
          (item) => item.code === serviceCode && item.active !== false,
        );
        const expiresAt = expiresAtFromDate(row.expiresAt);
        if (!provider || !service || expiresAt === null) {
          throw new Error('This voucher row is no longer valid.');
        }

        const response = await voucher.create(
          {
            funder: address,
            beneficiaryRef: row.beneficiaryRef.trim().replace(/^0x/i, ''),
            provider: provider.address,
            serviceCode,
            amount: toBaseUnits(row.amount),
            expiresAt,
          },
          signTransaction,
        );
        const id =
          typeof response.returnValue === 'bigint' ||
          typeof response.returnValue === 'number'
            ? String(response.returnValue)
            : null;
        created.push({ row: index + 1, id, hash: response.hash });
      } catch (cause) {
        failed = {
          row: index + 1,
          message: humaniseError(cause, VOUCHER_ERRORS),
        };
        break;
      }
    }

    if (created.length > 0) {
      try {
        await invalidateVouchers();
      } catch (cause) {
        setRefreshError(
          `Vouchers were submitted, but the list could not be refreshed: ${
            cause instanceof Error ? cause.message : String(cause)
          }`,
        );
      }
    }
    setResult({
      created,
      failed,
      skipped: failed ? rows.length - failed.row : 0,
    });
    setStep('results');
    setBusy(false);
  }

  function startOver() {
    setRows([emptyDraft()]);
    setResult(null);
    setProgress(0);
    setError('');
    setRefreshError('');
    setStep('edit');
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase text-[var(--color-brand)]">
          Programme manager
        </p>
        <h1 className="mt-1 text-2xl font-semibold">Bulk voucher creation</h1>
      </header>

      <Alert kind="info">
        Each voucher is a separate on-chain transaction and requires its own
        wallet approval. If one fails, later rows are not submitted; earlier
        successful transactions remain on chain. CSV data stays in this browser.
        Include opaque 64-character beneficiary references only—never patient
        names, identifiers, or secret keys. This wizard accepts up to{' '}
        {MAX_BULK_VOUCHERS} vouchers per batch.
      </Alert>

      {providerError && (
        <Alert>
          Active clinics could not be loaded: {String(providerError)}
        </Alert>
      )}
      {error && <Alert>{error}</Alert>}
      {refreshError && <Alert>{refreshError}</Alert>}

      {step === 'edit' && (
        <>
          <Card className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">Add voucher details</h2>
                <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
                  Enter rows manually or load the five-column CSV template.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  onClick={() =>
                    downloadCsv('bulk-voucher-template.csv', [
                      [...BULK_VOUCHER_HEADERS],
                    ])
                  }
                >
                  Download CSV template
                </Button>
                <label className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-[var(--color-line)] px-4 py-2 text-sm font-medium hover:bg-[var(--color-canvas)]">
                  {fileBusy ? 'Reading CSV…' : 'Import CSV'}
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    disabled={fileBusy}
                    className="sr-only"
                    onChange={(event) => {
                      void importCsv(event.target.files?.[0]);
                      event.currentTarget.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            {providersLoading ? (
              <p role="status" className="text-sm text-[var(--color-ink-soft)]">
                Loading active clinics…
              </p>
            ) : providers.length === 0 ? (
              <Empty>
                No active clinics are available for voucher creation.
              </Empty>
            ) : (
              <div className="space-y-5">
                {rows.map((row, index) => {
                  const provider = providers.find(
                    (item) => item.address === row.provider,
                  );
                  const services =
                    provider?.services.filter(
                      (service) => service.active !== false,
                    ) ?? [];
                  const rowError = rowErrors[index];
                  return (
                    <fieldset
                      key={index}
                      className="space-y-4 rounded-lg border border-[var(--color-line)] p-4"
                    >
                      <legend className="px-1 text-sm font-semibold">
                        Voucher {index + 1}
                      </legend>
                      <label
                        className="block space-y-1 text-sm"
                        htmlFor={`ref-${index}`}
                      >
                        <span className="font-medium">
                          Beneficiary reference
                        </span>
                        <input
                          id={`ref-${index}`}
                          value={row.beneficiaryRef}
                          onChange={(event) =>
                            updateRow(index, {
                              beneficiaryRef: event.target.value,
                            })
                          }
                          placeholder="64-character opaque hexadecimal reference"
                          autoComplete="off"
                          className="block min-h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 font-mono text-sm"
                        />
                      </label>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <label
                          className="block space-y-1 text-sm"
                          htmlFor={`provider-${index}`}
                        >
                          <span className="font-medium">Active clinic</span>
                          <select
                            id={`provider-${index}`}
                            value={row.provider}
                            onChange={(event) =>
                              updateRow(index, {
                                provider: event.target.value,
                                serviceCode: '',
                              })
                            }
                            className="block min-h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3"
                          >
                            <option value="">Choose a clinic</option>
                            {providers.map((item) => (
                              <option key={item.address} value={item.address}>
                                {item.name} — {item.country}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label
                          className="block space-y-1 text-sm"
                          htmlFor={`service-${index}`}
                        >
                          <span className="font-medium">Service</span>
                          <select
                            id={`service-${index}`}
                            value={row.serviceCode}
                            disabled={!provider}
                            onChange={(event) =>
                              updateRow(index, {
                                serviceCode: event.target.value,
                              })
                            }
                            className="block min-h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 disabled:opacity-50"
                          >
                            <option value="">Choose a service</option>
                            {services.map((service) => (
                              <option key={service.code} value={service.code}>
                                {service.label} — ${formatUsdc(service.price)}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label
                          className="block space-y-1 text-sm"
                          htmlFor={`amount-${index}`}
                        >
                          <span className="font-medium">Amount (USDC)</span>
                          <input
                            id={`amount-${index}`}
                            value={row.amount}
                            onChange={(event) =>
                              updateRow(index, { amount: event.target.value })
                            }
                            inputMode="decimal"
                            placeholder="0.00"
                            className="block min-h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3"
                          />
                        </label>

                        <label
                          className="block space-y-1 text-sm"
                          htmlFor={`expiry-${index}`}
                        >
                          <span className="font-medium">Expiry date</span>
                          <input
                            id={`expiry-${index}`}
                            type="date"
                            min={new Date().toISOString().slice(0, 10)}
                            value={row.expiresAt}
                            onChange={(event) =>
                              updateRow(index, {
                                expiresAt: event.target.value,
                              })
                            }
                            className="block min-h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3"
                          />
                          <span className="text-xs text-[var(--color-ink-soft)]">
                            Valid through 23:59:59 UTC on this date.
                          </span>
                        </label>
                      </div>

                      {rowError && (
                        <p role="alert" className="text-sm text-red-700">
                          {rowError}
                        </p>
                      )}
                      {rows.length > 1 && (
                        <Button
                          variant="ghost"
                          onClick={() =>
                            setRows((current) =>
                              current.filter(
                                (_, rowIndex) => rowIndex !== index,
                              ),
                            )
                          }
                        >
                          Remove row
                        </Button>
                      )}
                    </fieldset>
                  );
                })}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Button
                    variant="ghost"
                    disabled={rows.length >= MAX_BULK_VOUCHERS}
                    onClick={() =>
                      setRows((current) => [...current, emptyDraft()])
                    }
                  >
                    Add another voucher
                  </Button>
                  <Button
                    disabled={!canReview || providersLoading}
                    onClick={() => {
                      setError('');
                      setStep('review');
                    }}
                  >
                    Review {rows.length} voucher{rows.length === 1 ? '' : 's'}
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </>
      )}

      {step === 'review' && (
        <Card className="space-y-5 p-5">
          <div>
            <h2 className="text-lg font-semibold">Review batch</h2>
            <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
              Confirm every recipient reference, service, amount, and expiry.
              Signing submits each row as a separate transaction.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[42rem] text-start text-sm">
              <thead>
                <tr className="border-b border-[var(--color-line)] text-[var(--color-ink-soft)]">
                  <th className="py-2 pe-3"># / beneficiary ref</th>
                  <th className="py-2 pe-3">Clinic / service</th>
                  <th className="py-2 pe-3 text-end">Amount</th>
                  <th className="py-2 text-end">Expires</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const provider = providers.find(
                    (item) => item.address === row.provider,
                  );
                  const service = provider?.services.find(
                    (item) => item.code === Number(row.serviceCode),
                  );
                  return (
                    <tr
                      key={index}
                      className="border-b border-[var(--color-line)]"
                    >
                      <td className="py-3 pe-3">
                        {index + 1}{' '}
                        <code className="text-xs">
                          {row.beneficiaryRef.slice(0, 10)}…
                          {row.beneficiaryRef.slice(-6)}
                        </code>
                      </td>
                      <td className="py-3 pe-3">
                        {provider?.name ?? row.provider}
                        <span className="block text-xs text-[var(--color-ink-soft)]">
                          {service?.label ?? `Service ${row.serviceCode}`}
                        </span>
                      </td>
                      <td className="py-3 pe-3 text-end">${row.amount}</td>
                      <td className="py-3 text-end">{row.expiresAt}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan={2} className="py-3 text-start">
                    Total batch amount
                  </th>
                  <td className="py-3 pe-3 text-end font-semibold">
                    ${formatUsdc(total)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          <Alert kind="info">
            The next step will request {rows.length} separate wallet signatures.
            You can stop after any transaction; completed rows will not be
            rolled back.
          </Alert>
          {!address && (
            <Alert kind="info">
              Connect the wallet that will fund these vouchers before
              continuing.
            </Alert>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setStep('edit')}
            >
              Back to edit
            </Button>
            <Button disabled={busy} onClick={() => void createBatch()}>
              {busy
                ? `Submitting ${progress} of ${rows.length}…`
                : 'Create vouchers'}
            </Button>
          </div>
          {busy && (
            <p role="status" aria-live="polite" className="text-sm">
              Submitting voucher {progress} of {rows.length}.
            </p>
          )}
        </Card>
      )}

      {step === 'results' && result && (
        <Card className="space-y-4 p-5">
          <h2 className="text-lg font-semibold">Batch results</h2>
          <p className="text-sm">
            {result.created.length} of {rows.length} voucher
            {rows.length === 1 ? '' : 's'} submitted successfully.
          </p>
          {result.created.length > 0 && (
            <ul className="space-y-2">
              {result.created.map((item) => (
                <li
                  key={item.hash}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-line)] p-3 text-sm"
                >
                  <span>
                    Row {item.row}
                    {item.id ? ` — voucher #${item.id}` : ''}
                  </span>
                  <ExplorerLink href={explorerTx(item.hash)}>
                    View transaction
                  </ExplorerLink>
                </li>
              ))}
            </ul>
          )}
          {result.failed && (
            <Alert>
              Row {result.failed.row} failed: {result.failed.message}
              {result.skipped > 0 &&
                ` ${result.skipped} later row(s) were not submitted.`}
              {
                ' A network timeout can leave a transaction pending; check its status before retrying this row.'
              }
            </Alert>
          )}
          <Button onClick={startOver}>Start a new batch</Button>
        </Card>
      )}
    </div>
  );
}
