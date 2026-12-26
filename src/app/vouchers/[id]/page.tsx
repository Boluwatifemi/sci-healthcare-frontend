'use client';

import { LocalEstimate } from '@/components/LocalEstimate';
import { DetailLink } from '@/components/DetailLink';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { use, useEffect, useState } from 'react';

import { ApiError } from '@/lib/api';
import {
  formatCurrency,
  formatDate,
  formatUsdc,
  shortAddress,
} from '@/lib/amounts';
import { config, explorerContract, explorerTx } from '@/lib/config';
import { humaniseError, VOUCHER_ERRORS } from '@/lib/errors';
import { type VoucherAction } from '@/lib/voucher-actions';
import {
  useLiveUpdates,
  useNameIndex,
  useNow,
  usePresenceSecret,
  useProviders,
  useSponsorMatch,
  useVoucher,
  useVoucherEvents,
} from '@/lib/hooks';
import {
  voucher as voucherContract,
  sponsor as sponsorDesk,
} from '@/lib/protocol';
import { getPresenceSecret } from '@/lib/presence-proof';
import { eligibleRedirects } from '@/lib/redirect';
import { problemReportUrl } from '@/lib/report-problem';
import { rememberRecentVoucherId } from '@/lib/recent-vouchers';
import {
  stepTxHashes,
  voucherTimeline,
  getStatusExplanationKey,
  type StepState,
  type VoucherRole,
} from '@/lib/timeline';
import { useWallet } from '@/lib/wallet';
import { BeneficiaryFeedback } from '@/components/BeneficiaryFeedback';
import { CopyValue } from '@/components/CopyValue';
import { ShareReceiptButton } from '@/components/ShareReceiptButton';
import { CopyVoucherDetails } from '@/components/CopyVoucherDetails';
import { SkeletonDetail } from '@/components/Skeleton';
import { VoucherImageButton } from '@/components/VoucherImageButton';
import { VoucherQr } from '@/components/VoucherQr';
import { VoucherRow } from '@/components/VoucherRow';
import {
  Alert,
  Button,
  Card,
  ExplorerLink,
  Field,
  Modal,
  StatusBadge,
} from '@/components/ui';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import { useToast } from '@/components/Toast';
import { GlossaryTerm } from '@/components/GlossaryTerm';
import { buildVoucherExpiryIcs } from '@/lib/ics';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { detailHref } from '@/lib/detail-prefetch';

/**
 * Voucher ids are positive integers. Anything else (empty, non-numeric,
 * negative, zero, decimals) is not a voucher and must not reach the API.
 */
function isValidVoucherId(id: string): boolean {
  if (!/^[1-9]\d*$/.test(id)) return false;
  return Number.isSafeInteger(Number(id));
}

/**
 * One voucher, end to end: what it pays for, where it is in its lifecycle,
 * and the receipt once it settles. Shareable by link; everything shown is
 * already public on the ledger.
 *
 * Uses SWR caching (#63) and live updates via SSE with polling fallback (#64).
 */
export default function VoucherPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { address, signTransaction } = useWallet();
  const { t, locale } = useLocaleContext();
  const toast = useToast();
  const now = useNow();
  const names = useNameIndex();
  const [copied, setCopied] = useState(false);
  const [redirectOpen, setRedirectOpen] = useState(false);
  const [redirectTarget, setRedirectTarget] = useState<string | null>(null);
  const [redirectBusy, setRedirectBusy] = useState(false);

  function voucherShareMessage() {
    const url = new URL(`/vouchers/${id}`, window.location.origin).toString();
    return `A healthcare voucher is ready for you: ${url}`;
  }
  // Validate before any hook fires a request: an invalid id is a missing page.
  const validId = isValidVoucherId(id);

  async function copyLink() {
    try {
      const url = typeof window !== 'undefined' ? window.location.href : '';
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success(t('components.toast.copied'));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t('components.toast.copyFailed'));
    }
  }

  async function shareVoucher() {
    const message = voucherShareMessage();
    if (typeof navigator.share !== 'function') {
      await copyLink();
      return;
    }
    try {
      await navigator.share({ title: 'Healthcare voucher', text: message });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        await copyLink();
      }
    }
  }

  const {
    voucher: v,
    isChainFallback,
    error,
    rawError,
    mutate,
  } = useVoucher(validId ? id : undefined);
  // Only fetched once the funder opens the move dialog (#287).
  const { providers: redirectProviders, isLoading: redirectLoading } =
    useProviders(redirectOpen ? { status: 'Active' } : null);
  const loadedVoucherId = v?.id;
  useEffect(() => {
    if (loadedVoucherId) rememberRecentVoucherId(loadedVoucherId);
  }, [loadedVoucherId]);

  // Per-step transaction hashes (#18). An indexer without the events
  // endpoint (backend #13) yields an empty list and the history renders
  // exactly as before, only without the "view transaction" links.
  const { events } = useVoucherEvents(validId ? id : undefined);
  useLiveUpdates({ voucherId: validId ? id : undefined });

  // #285: the secret saved when this browser funded the voucher, so the
  // patient pass can carry the code. Nothing is fetched for it: an SWR
  // fetcher reads local storage once the voucher id is known.
  const { secret: presenceSecret } = usePresenceSecret(
    validId && v?.id ? String(v.id) : null,
  );

  // #293: which match, if any, this voucher is on either side of. Both
  // reads are skipped entirely when the sponsor contract is not configured.
  const sponsorReady = sponsorDesk.enabled();
  const { asMatched: matchAsMatched, match } = useSponsorMatch(
    validId && v?.id ? String(v.id) : null,
    sponsorReady,
  );

  if (!validId) notFound();
  // An unknown voucher number is a missing page, not an API failure.
  if (rawError instanceof ApiError && rawError.status === 404) notFound();
  if (error) return <Alert>{error}</Alert>;
  if (!v) return <SkeletonDetail />;

  // Offer the actions this wallet can take. settle and refund are
  // permissionless, so anyone may trigger them once they are due.
  const funderActions = ['dispute', 'refund', 'settle'] as const;
  // The reduce action is available for funded vouchers where the escrowed
  // amount exceeds the listed price for the service. The listed price check
  // is performed on the contract when the action is executed.
  const reduceAction = v.status === 'Funded' ? 'reduce' : null;
  const actions =
    address === v.funder
      ? reduceAction !== null
        ? [...funderActions, 'reduce']
        : funderActions
      : address === v.provider.address
        ? (['claim', 'settle'] as const)
        : (['settle', 'refund'] as const);

  const steps = voucherTimeline(v, v.receipt, now, stepTxHashes(events));

  // The contract will only accept an active clinic that offers this service
  // at or below the escrow (#287).
  const redirectCandidates = eligibleRedirects(redirectProviders, {
    serviceCode: v.serviceCode,
    amount: BigInt(v.amount),
    exclude: v.provider.address,
  });
  const redirectChosen =
    redirectCandidates.find(
      (candidate) => candidate.address === redirectTarget,
    ) ?? null;

  async function confirmRedirect() {
    if (!address || !redirectChosen || !v) return;
    setRedirectBusy(true);
    try {
      const result = await voucherContract.redirect(
        address,
        v.id,
        redirectChosen.address,
        signTransaction,
      );
      await mutate();
      toast.success(
        <>
          {`Voucher moved to ${redirectChosen.name}.`}{' '}
          <ExplorerLink href={explorerTx(result.hash)}>
            {t('common.viewTransaction')}
          </ExplorerLink>
        </>,
      );
      setRedirectOpen(false);
      setRedirectTarget(null);
    } catch (err) {
      toast.error(humaniseError(err, VOUCHER_ERRORS));
    } finally {
      setRedirectBusy(false);
    }
  }

  function addToCalendar() {
    if (!v || typeof window === 'undefined') return;
    const expiresAtMs =
      typeof v.expiresAt === 'string'
        ? Date.parse(v.expiresAt)
        : v.expiresAt.getTime();
    const expiresAt = Math.floor(expiresAtMs / 1000);
    const ics = buildVoucherExpiryIcs({
      id: v.id,
      expiresAt,
      serviceLabel: v.serviceLabel ?? `Service ${v.serviceCode}`,
      voucherUrl: window.location.href,
    });
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voucher-${v.id}-expiry.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // Public facts only: the builder takes a narrow shape and deliberately
  // drops the beneficiary reference, funder address and every patient value
  // (#138).
  const reportHref = problemReportUrl({
    id: v.id,
    status: v.status,
    service: v.serviceLabel ?? `Service ${v.serviceCode}`,
    clinic: v.provider.name,
  });
  const shareMessage = voucherShareMessage();
  const encodedShareMessage = encodeURIComponent(shareMessage);

  const role: VoucherRole =
    address && address === v.funder
      ? 'funder'
      : address && address === v.provider.address
        ? 'clinic'
        : 'patient';
  const statusExplanation = t(getStatusExplanationKey(v.status, role));

  return (
    <div className="voucher-print-page space-y-6 print:space-y-3">
      <Breadcrumbs
        items={[
          { label: v.provider.name, href: detailHref({ kind: 'clinic', id: v.provider.address }) },
          { label: v.serviceLabel ?? `Service ${v.serviceCode}` },
        ]}
      />
      {isChainFallback && (
        <div className="print:hidden">
          <Alert kind="info">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">
                {t('voucher.chainDataBannerTitle')}
              </span>
              <span className="rounded bg-sky-100 px-2 py-0.5 text-xs font-semibold uppercase tracking-wider text-sky-800">
                {t('voucher.chainDataBadge')}
              </span>
            </div>
            <p className="mt-1 text-xs">{t('voucher.chainDataBannerText')}</p>
          </Alert>
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="mono text-xs text-[var(--color-ink-soft)]">
              {t('voucher.voucherNumber', { id: v.id })}
            </span>
            <StatusBadge status={v.status} role={role} />
            <button
              type="button"
              onClick={() => void copyLink()}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 py-0.5 text-xs font-medium text-[var(--color-ink-soft)] transition hover:border-[var(--color-brand)] hover:text-[var(--color-ink)]"
              aria-label="Copy link"
            >
              {copied ? (
                <span className="font-medium text-emerald-700">
                  {t('voucher.linkCopied')}
                </span>
              ) : (
                <>
                  <svg
                    aria-hidden="true"
                    className="h-3 w-3"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                  <span>{t('voucher.copyLink')}</span>
                </>
              )}
            </button>
            {/* Plain-text details for where a link will not open (#503). */}
            <CopyVoucherDetails voucher={v} />
            <button
              type="button"
              onClick={() => void shareVoucher()}
              className="inline-flex items-center rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 py-0.5 text-xs font-medium text-[var(--color-ink-soft)] transition hover:border-[var(--color-brand)] hover:text-[var(--color-ink)]"
              aria-label="Share voucher"
            >
              Share
            </button>
            <VoucherImageButton
              voucher={{
                voucherId: v.id,
                contract: config.contracts.voucher,
                service: v.serviceLabel ?? `Service ${v.serviceCode}`,
                clinic: v.provider.name,
                expires: formatDate(v.expiresAt, locale),
              }}
              hasPresenceCode={presenceSecret !== null}
              className="inline-flex items-center rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 py-0.5 text-xs font-medium text-[var(--color-ink-soft)] transition hover:border-[var(--color-brand)] hover:text-[var(--color-ink)]"
            />
            <a
              href={`https://wa.me/?text=${encodedShareMessage}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 py-0.5 text-xs font-medium text-[var(--color-ink-soft)] transition hover:border-[var(--color-brand)] hover:text-[var(--color-ink)]"
            >
              WhatsApp
            </a>
            <a
              href={`sms:?body=${encodedShareMessage}`}
              className="inline-flex items-center rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 py-0.5 text-xs font-medium text-[var(--color-ink-soft)] transition hover:border-[var(--color-brand)] hover:text-[var(--color-ink)]"
            >
              SMS
            </a>
          </div>
          <span className="sr-only" data-testid="voucher-status-explanation">
            {statusExplanation}
          </span>
          <h1 className="mt-1 text-xl font-semibold tracking-tight">
            {v.serviceLabel ?? `Service ${v.serviceCode}`}
          </h1>
          <p className="text-sm text-[var(--color-ink-soft)]">
            {t('voucher.at')}{' '}
            <DetailLink
              detail={{ kind: 'clinic', id: v.provider.address }}
              className="underline underline-offset-2"
            >
              {v.provider.name}
            </DetailLink>{' '}
            · {v.provider.country}
          </p>
          {match && (
            <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
              <span className="font-medium text-[var(--color-brand)]">
                {t('voucher.matchedBy', {
                  sponsor:
                    names.get(match.sponsor) ?? shortAddress(match.sponsor),
                })}
              </span>
              {' · '}
              {matchAsMatched
                ? t('voucher.matchOriginal', { id: match.originalVoucherId })
                : t('voucher.matchAdded', {
                    amount: `$${formatUsdc(match.amount, locale)}`,
                    id: match.matchedVoucherId,
                  })}
            </p>
          )}
        </div>
        <div className="text-end">
          <div className="mono text-2xl font-semibold">
            ${formatUsdc(v.amount, locale)}
          </div>
          <div className="text-xs text-[var(--color-ink-soft)]">
            {t('common.usdc')}
          </div>
          <LocalEstimate amount={v.amount} className="block" />
        </div>
      </div>

      <VoucherQr
        voucherId={v.id}
        contractAddress={config.contracts.voucher}
        serviceLabel={v.serviceLabel ?? `Service ${v.serviceCode}`}
        providerName={v.provider.name}
        amount={formatUsdc(v.amount, locale)}
        expiresAt={formatDate(v.expiresAt, locale)}
        presenceSecret={presenceSecret}
      />

      <div className="grid gap-6 md:grid-cols-[2fr_1fr] print:grid-cols-[2fr_1fr] print:gap-3">
        <Card className="voucher-print-history p-5 print:p-3">
          <h2 className="text-sm font-semibold">{t('voucher.history')}</h2>
          <ol className="mt-4 space-y-4 print:mt-2 print:space-y-2">
            {steps.map((s) => (
              <li key={s.label} className="flex gap-3">
                <span
                  aria-hidden
                  className={`mt-1 h-3 w-3 flex-none rounded-full ${DOT[s.state]}`}
                />
                <div className={s.state === 'skipped' ? 'opacity-50' : ''}>
                  <div className="text-sm font-medium">
                    {s.label}
                    <span className="sr-only"> ({s.state})</span>
                  </div>
                  <div className="text-xs text-[var(--color-ink-soft)]">
                    {s.detail}
                    {s.at && ` · ${formatDate(s.at, locale)}`}
                    {s.txHash && (
                      <>
                        {' · '}
                        <ExplorerLink href={explorerTx(s.txHash)}>
                          {t('common.viewTransaction')}
                        </ExplorerLink>
                      </>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </Card>

        <Card className="voucher-print-history space-y-4 p-5 print:space-y-2 print:p-3">
          <div className="print:hidden">
            <Field label={t('voucher.fundedBy')}>
              <CopyValue
                value={v.funder}
                name={names.get(v.funder)}
                label={t('components.copyValue.labels.funderAddress')}
              />
            </Field>
          </div>
          <Field label={t('voucher.expires')}>
            <div className="flex items-center gap-2">
              {formatDate(v.expiresAt, locale)}
              <button
                type="button"
                onClick={addToCalendar}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 py-0.5 text-xs font-medium text-[var(--color-ink-soft)] transition hover:border-[var(--color-brand)] hover:text-[var(--color-ink)]"
                aria-label={t('voucher.addToCalendar')}
              >
                {t('voucher.addToCalendar')}
              </button>
            </div>
          </Field>
          {v.status === 'Settled' && v.settledNet && (
            <Field label={t('voucher.clinicReceived')}>
              <span className="mono">${formatUsdc(v.settledNet, locale)}</span>
              {v.settledFee && (
                <span className="text-xs text-[var(--color-ink-soft)]">
                  {' '}
                  ({t('voucher.fee')} ${formatUsdc(v.settledFee, locale)})
                </span>
              )}
            </Field>
          )}
          {v.disputeOutcome && (
            <Field label={t('voucher.disputeOutcome')}>
              <span className="font-medium">
                {v.disputeOutcome}
                {v.disputeResolvedAt &&
                  ` · ${formatDate(v.disputeResolvedAt, locale)}`}
              </span>
            </Field>
          )}
          {v.receipt && (
            <Field label={t('voucher.careReceipt')}>
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  {t('voucher.minted')}{' '}
                  {formatDate(v.receipt.settledAt, locale)}
                </span>
                <Link href={`/vouchers/${v.id}/receipt`} className="underline print:hidden">
                  {t('receiptView.view')}
                </Link>
                {/* Public receipt facts only; never the patient reference (#122). */}
                <ShareReceiptButton
                  className="print:hidden"
                  receipt={{
                    voucherId: v.id,
                    service:
                      v.receipt.serviceLabel ??
                      v.serviceLabel ??
                      `Service ${v.serviceCode}`,
                    clinic: v.receipt.providerName ?? v.provider.name,
                    amount: formatUsdc(v.receipt.amount, locale),
                    settledOn: formatDate(v.receipt.settledAt, locale),
                  }}
                />
              </div>
            </Field>
          )}
          <div className="space-y-4 print:hidden">
            <Field
              label={
                <GlossaryTerm term="beneficiaryRef">
                  {t('voucher.patientReference')}
                </GlossaryTerm>
              }
            >
              <CopyValue
                value={v.beneficiaryRef}
                display={`${v.beneficiaryRef.slice(0, 16)}…`}
                label={t('components.copyValue.labels.patientReference')}
              />
            </Field>
            <p className="text-xs text-[var(--color-ink-soft)]">
              {t('voucher.patientReferenceNote')}
            </p>
            <ExplorerLink href={explorerContract(config.contracts.voucher)}>
              {t('voucher.viewContract')}
            </ExplorerLink>
          </div>
        </Card>
      </div>

      {v.status === 'Settled' && (
        <BeneficiaryFeedback voucherId={v.id} t={t} />
      )}

      {/* A funded voucher whose clinic cannot deliver can be moved before
          the patient attends (#287). Only the funder may redirect it. */}
      {address === v.funder && v.status === 'Funded' && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5 print:hidden">
          <div>
            <h2 className="text-sm font-semibold">
              {t('voucher.redirect.action')}
            </h2>
            <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
              {t('voucher.redirect.intro', {
                amount: formatCurrency(v.amount, 'USD', locale),
              })}
            </p>
          </div>
          <Button variant="ghost" onClick={() => setRedirectOpen(true)}>
            {t('voucher.redirect.action')}
          </Button>
        </Card>
      )}

      <Modal
        open={redirectOpen}
        onClose={() => {
          if (!redirectBusy) setRedirectOpen(false);
        }}
        title={t('voucher.redirect.title', { id: v.id })}
        actions={
          <>
            <Button
              disabled={!redirectChosen || redirectBusy}
              onClick={() => void confirmRedirect()}
            >
              {redirectBusy
                ? t('voucher.redirect.moving')
                : t('voucher.redirect.confirm')}
            </Button>
            <Button
              variant="ghost"
              disabled={redirectBusy}
              onClick={() => setRedirectOpen(false)}
            >
              {t('common.cancel')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {redirectLoading ? (
            <p role="status">{t('voucher.redirect.loading')}</p>
          ) : redirectCandidates.length === 0 ? (
            <p>
              {t('voucher.redirect.empty', {
                amount: formatCurrency(v.amount, 'USD', locale),
              })}
            </p>
          ) : (
            <>
              <label className="block">
                <span className="text-xs tracking-wide text-[var(--color-ink-soft)] uppercase">
                  {t('voucher.redirect.choose')}
                </span>
                <select
                  value={redirectTarget ?? ''}
                  onChange={(event) =>
                    setRedirectTarget(event.target.value || null)
                  }
                  className="mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
                >
                  <option value="">—</option>
                  {redirectCandidates.map((candidate) => (
                    <option key={candidate.address} value={candidate.address}>
                      {t('voucher.redirect.option', {
                        clinic: candidate.name,
                        price: formatCurrency(candidate.price, 'USD', locale),
                      })}
                    </option>
                  ))}
                </select>
              </label>
              {redirectChosen && (
                <p className="text-sm">
                  {t('voucher.redirect.confirmIntro', {
                    clinic: redirectChosen.name,
                    price: formatCurrency(redirectChosen.price, 'USD', locale),
                    amount: formatCurrency(v.amount, 'USD', locale),
                  })}
                </p>
              )}
            </>
          )}
        </div>
      </Modal>

      {/* The clinic can also claim from a scanned voucher link; the patient
          check guards that path too (#33). */}
      <div className="print:hidden">
        <VoucherRow
          v={v}
          actions={[...actions] as VoucherAction[]}
          onDone={() => {
            void mutate();
          }}
          summary={false}
          requirePatientMatch
        />
      </div>

      {/* Only the funder can dispute, but anyone who notices a problem can
          report it (#138). The prefilled issue carries public voucher
          details only — never the patient reference. */}
      <Card className="space-y-2 p-5 print:hidden">
        <h2 className="text-sm font-semibold">{t('voucher.reportProblem')}</h2>
        <p className="text-xs leading-relaxed text-[var(--color-ink-soft)]">
          {t('voucher.reportProblemIntro')}
        </p>
        <a
          href={reportHref}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-sm font-medium text-[var(--color-brand)] underline underline-offset-2 hover:opacity-80"
        >
          {t('voucher.reportProblemAction')}
          <span aria-hidden="true">↗</span>
        </a>
      </Card>
    </div>
  );
}

const DOT: Record<StepState, string> = {
  done: 'bg-[var(--color-brand)]',
  current: 'bg-amber-400 ring-4 ring-amber-100',
  upcoming: 'bg-[var(--color-line)]',
  skipped: 'bg-[var(--color-line)]',
};
