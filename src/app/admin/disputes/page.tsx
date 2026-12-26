'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';

import { useToast } from '@/components/Toast';
import { Alert, Button, Card, Empty, ExplorerLink, Modal } from '@/components/ui';
import { api, type Voucher } from '@/lib/api';
import { formatCurrency } from '@/lib/amounts';
import { explorerTx } from '@/lib/config';
import { humaniseError, VOUCHER_ERRORS } from '@/lib/errors';
import { useAdminAccess } from '@/lib/hooks';
import { disputeReasonLabel } from '@/lib/disputes';
import {
  defaultDisputePriority,
  filterAndSortDisputes,
  type DisputePriority,
} from '@/lib/dispute-management';
import { useWallet } from '@/lib/wallet';
import { voucher as voucherContract } from '@/lib/protocol';

const PAGE_SIZE = 25;
const MAX_EVIDENCE_FILE_SIZE = 10 * 1024 * 1024;
const MAX_EVIDENCE_FILES = 5;
const MAX_EVIDENCE_TOTAL_SIZE = 25 * 1024 * 1024;
const EVIDENCE_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
]);

type Resolution = { voucher: Voucher; refundFunder: boolean };
type EvidenceFiles = Record<string, File[]>;

export default function DisputeManagementPage() {
  const { address, signTransaction, connect } = useWallet();
  const { isAdmin, isLoading: checkingAdmin, error: accessError } =
    useAdminAccess(address);
  const toast = useToast();
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState('');
  const [priorities, setPriorities] = useState<Record<string, DisputePriority>>(
    {},
  );
  const [evidence, setEvidence] = useState<EvidenceFiles>({});
  const [evidenceError, setEvidenceError] = useState<string | null>(null);
  const [resolution, setResolution] = useState<Resolution | null>(null);
  /**
   * The contract payout for one voucher. Keyed by the voucher it was asked
   * for, so opening another dispute shows "calculating" rather than the
   * previous voucher's figures, without clearing state during render.
   */
  const [quoted, setQuoted] = useState<{
    voucherId: string;
    quote: [bigint, bigint] | null;
    error: string | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const { data, error, mutate } = useSWR(
    isAdmin ? ['admin-dispute-management', offset] : null,
    () =>
      api.vouchers({
        status: 'Disputed',
        limit: PAGE_SIZE,
        offset,
      }),
  );

  useEffect(() => {
    if (!resolution || resolution.refundFunder) return;
    const { id: voucherId, amount } = resolution.voucher;
    let cancelled = false;
    void voucherContract
      .quote(BigInt(amount))
      .then((amounts) => {
        if (!cancelled) setQuoted({ voucherId, quote: amounts, error: null });
      })
      .catch((cause: unknown) => {
        if (!cancelled)
          setQuoted({
            voucherId,
            quote: null,
            error: cause instanceof Error ? cause.message : String(cause),
          });
      });
    return () => {
      cancelled = true;
    };
  }, [resolution]);

  // Only the figures asked for by the dispute now open count.
  const quotedNow =
    resolution && quoted?.voucherId === resolution.voucher.id ? quoted : null;
  const quote = quotedNow?.quote ?? null;
  const quoteError = quotedNow?.error ?? null;
  const quoteLoading = Boolean(
    resolution && !resolution.refundFunder && !quotedNow,
  );

  const visible = useMemo(
    () => filterAndSortDisputes(data?.vouchers ?? [], search, priorities),
    [data?.vouchers, priorities, search],
  );

  function addEvidence(voucherId: string, fileList: FileList | null) {
    if (!fileList) return;
    const files = Array.from(fileList);
    const invalid = files.find(
      (file) =>
        !EVIDENCE_TYPES.has(file.type) || file.size > MAX_EVIDENCE_FILE_SIZE,
    );
    if (invalid) {
      setEvidenceError(
        'Evidence must be a PDF, image, or text file no larger than 10 MB.',
      );
      return;
    }
    const existing = evidence[voucherId] ?? [];
    if (
      existing.length + files.length > MAX_EVIDENCE_FILES ||
      [...existing, ...files].reduce((size, file) => size + file.size, 0) >
        MAX_EVIDENCE_TOTAL_SIZE
    ) {
      setEvidenceError(
        'Attach no more than 5 files or 25 MB of evidence to one dispute.',
      );
      return;
    }
    setEvidenceError(null);
    setEvidence((current) => ({
      ...current,
      [voucherId]: [...(current[voucherId] ?? []), ...files],
    }));
  }

  function removeEvidence(voucherId: string, index: number) {
    setEvidence((current) => ({
      ...current,
      [voucherId]: (current[voucherId] ?? []).filter(
        (_, fileIndex) => fileIndex !== index,
      ),
    }));
  }

  async function resolveDispute() {
    if (!resolution) return;
    if (!address) {
      void connect();
      return;
    }
    setBusy(true);
    try {
      const result = await voucherContract.resolveDispute(
        address,
        resolution.voucher.id,
        resolution.refundFunder,
        signTransaction,
      );
      toast.success(
        <>
          Dispute resolution submitted.{' '}
          <ExplorerLink href={explorerTx(result.hash)}>
            View transaction
          </ExplorerLink>
        </>,
      );
      setEvidence((current) => {
        const next = { ...current };
        delete next[resolution.voucher.id];
        return next;
      });
      setResolution(null);
      await mutate();
    } catch (cause) {
      toast.error(humaniseError(cause, VOUCHER_ERRORS));
    } finally {
      setBusy(false);
    }
  }

  if (!address) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Dispute management</h1>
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
    return <p role="status">Checking contract administrator…</p>;
  }
  if (!isAdmin) {
    return <Empty>This wallet is not the administrator of both contracts.</Empty>;
  }

  const total = data?.total ?? 0;
  const canResolve =
    !!resolution &&
    !busy &&
    !quoteLoading &&
    !quoteError &&
    (resolution.refundFunder || quote !== null);

  return (
    <div className="space-y-6">
      <header className="space-y-2 border-b border-[var(--color-line)] pb-4">
        <Link
          href="/admin"
          className="text-sm font-medium text-[var(--color-brand)] underline underline-offset-2"
        >
          &larr; Admin console
        </Link>
        <h1 className="text-2xl font-semibold">Dispute management</h1>
        <p className="text-sm text-[var(--color-ink-soft)]">
          Review open disputes, prioritize cases, inspect locally supplied
          evidence, and resolve outcomes on chain.
        </p>
      </header>

      {accessError && <Alert>{`Could not verify administrator: ${accessError}`}</Alert>}
      {error && <Alert>{`Disputes could not be loaded: ${String(error)}`}</Alert>}

      <Card className="space-y-3 p-4">
        <label className="block">
          <span className="text-xs font-medium">Search disputes</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Voucher number, clinic, country, or reason code"
            className="mt-1 h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 text-sm"
          />
        </label>
        <p className="text-sm text-[var(--color-ink-soft)]">
          {total} open {total === 1 ? 'dispute' : 'disputes'}
        </p>
      </Card>

      {!data?.vouchers.length && !error ? (
        <Empty>{data ? 'No vouchers are currently disputed.' : 'Loading disputes…'}</Empty>
      ) : (
        <div className="divide-y divide-[var(--color-line)] border-y border-[var(--color-line)]">
          {visible.map((voucher) => {
            const priority =
              priorities[voucher.id] ??
              defaultDisputePriority(voucher.disputeReason);
            const files = evidence[voucher.id] ?? [];
            return (
              <article key={voucher.id} className="space-y-4 py-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">Voucher #{voucher.id}</h2>
                    <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
                      {voucher.provider.name} · {voucher.provider.country} ·{' '}
                      {formatCurrency(voucher.amount)}
                    </p>
                    <p className="mt-1 text-sm">
                      Reason:{' '}
                      {disputeReasonLabel(voucher.disputeReason) ??
                        'No reason code supplied'}
                    </p>
                  </div>
                  <label className="text-sm">
                    <span className="mr-2 text-xs font-medium">Priority</span>
                    <select
                      value={priority}
                      onChange={(event) =>
                        setPriorities((current) => ({
                          ...current,
                          [voucher.id]: event.target.value as DisputePriority,
                        }))
                      }
                      className="h-10 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-2"
                    >
                      <option value="high">High</option>
                      <option value="normal">Normal</option>
                      <option value="low">Low</option>
                    </select>
                  </label>
                </div>

                <div className="space-y-2">
                  <label className="block text-sm font-medium">
                    Attach evidence for review
                    <input
                      type="file"
                      multiple
                      accept="application/pdf,image/jpeg,image/png,image/webp,text/plain"
                      onChange={(event) => {
                        addEvidence(voucher.id, event.currentTarget.files);
                        event.currentTarget.value = '';
                      }}
                      className="mt-1 block w-full text-sm"
                    />
                  </label>
                  <p className="text-xs text-[var(--color-ink-soft)]">
                    Attachments stay in this browser session; they are not
                    uploaded or written to the contract.
                  </p>
                  {files.length > 0 && (
                    <ul className="space-y-1">
                      {files.map((file, index) => (
                        <li
                          key={`${file.name}:${file.lastModified}:${index}`}
                          className="flex flex-wrap items-center gap-2 text-sm"
                        >
                          <span>{file.name}</span>
                          <span className="text-xs text-[var(--color-ink-soft)]">
                            ({Math.ceil(file.size / 1024)} KB)
                          </span>
                          <Button
                            variant="ghost"
                            onClick={() => {
                              const url = URL.createObjectURL(file);
                              window.open(
                                url,
                                '_blank',
                                'noopener,noreferrer',
                              );
                              window.setTimeout(
                                () => URL.revokeObjectURL(url),
                                60_000,
                              );
                            }}
                          >
                            Preview
                          </Button>
                          <Button
                            variant="ghost"
                            onClick={() => removeEvidence(voucher.id, index)}
                          >
                            Remove
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="danger"
                    disabled={busy}
                    onClick={() =>
                      setResolution({ voucher, refundFunder: true })
                    }
                  >
                    Refund funder
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      setResolution({ voucher, refundFunder: false })
                    }
                  >
                    Pay clinic
                  </Button>
                </div>
              </article>
            );
          })}
          {visible.length === 0 && (
            <Empty>No open disputes match this search.</Empty>
          )}
        </div>
      )}

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-end gap-3 text-sm">
          <Button
            variant="ghost"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            Previous
          </Button>
          <span>
            {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
          </span>
          <Button
            variant="ghost"
            disabled={offset + PAGE_SIZE >= total}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Next
          </Button>
        </div>
      )}

      {evidenceError && <Alert>{evidenceError}</Alert>}

      <Modal
        open={resolution !== null}
        onClose={() => {
          if (!busy) setResolution(null);
        }}
        title={
          resolution
            ? `Resolve voucher #${resolution.voucher.id}`
            : 'Resolve dispute'
        }
        actions={
          <>
            <Button
              variant={resolution?.refundFunder ? 'danger' : 'primary'}
              disabled={!canResolve}
              onClick={() => void resolveDispute()}
            >
              {busy ? 'Submitting…' : 'Confirm resolution'}
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setResolution(null)}
            >
              Cancel
            </Button>
          </>
        }
      >
        {resolution && (
          <div className="space-y-3">
            {resolution.refundFunder ? (
              <p>
                The funder receives the full escrow of{' '}
                <strong>{formatCurrency(resolution.voucher.amount)}</strong>.
                The clinic receives nothing.
              </p>
            ) : (
              <>
                {quoteLoading && <p role="status">Calculating payout…</p>}
                {quoteError && (
                  <Alert>{`Could not calculate the contract payout: ${quoteError}`}</Alert>
                )}
                {quote && (
                  <p>
                    The clinic receives{' '}
                    <strong>{formatCurrency(quote[1])}</strong>; the protocol
                    fee is {formatCurrency(quote[0])}. The funder receives
                    nothing.
                  </p>
                )}
              </>
            )}
            <p className="text-xs text-[var(--color-ink-soft)]">
              This outcome is final and recorded on chain. Review all available
              evidence before confirming.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
