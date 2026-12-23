'use client';

import { DetailLink } from '@/components/DetailLink';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';

import type { Provider, Service } from '@/lib/api';
import {
  formatDate,
  formatUsdc,
  formatXlm,
  toAmountInput,
  toBaseUnits,
  validateAmountInput,
} from '@/lib/amounts';
import { trackEvent } from '@/lib/analytics';
import { beneficiaryRef, generateKey, localIdentity } from '@/lib/beneficiary';
import { invalidateVouchers, useUsdcTrustline } from '@/lib/hooks';
import { useSavedIdentity } from '@/lib/useSavedIdentity';
import { config, explorerTx, isTestnet } from '@/lib/config';
import { humaniseError, VOUCHER_ERRORS } from '@/lib/errors';
import {
  EXPIRY_OPTIONS,
  expiresAtFor,
  minExpiryDate,
  type ExpiryChoice,
} from '@/lib/expiry';
import { usdc, voucher } from '@/lib/protocol';
import { quoteXlmForUsdc } from '@/lib/stellar';
import { sponsorshipAvailable, SPONSOR_MAX_AMOUNT } from '@/lib/sponsorship';
import { useWallet } from '@/lib/wallet';
import { SavedPatientControls } from '@/components/SavedPatientControls';
import { Sep7FundPanel } from '@/components/Sep7FundPanel';
import { TestUsdc } from '@/components/TestUsdc';
import { CopyValue } from '@/components/CopyValue';
import { useToast } from '@/components/Toast';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { useTransactionStatus } from '@/lib/pending-tx';
import { clearCheckoutDraft } from '@/lib/checkout-draft';
import { Alert, Button, Card, ExplorerLink, Field } from '@/components/ui';

export interface ClinicCheckoutProps {
  provider: Provider;
  selectedServices: Service[];
  prefilledServiceCode?: number | null;
}

export function ClinicCheckout({
  provider,
  selectedServices,
  prefilledServiceCode,
}: ClinicCheckoutProps) {
  const address = provider.address;
  const { address: wallet, signTransaction, connect } = useWallet();
  const searchParams = useSearchParams();

  const selected = selectedServices.length === 1 ? selectedServices[0] : null;

  const saved = useSavedIdentity();
  const [identifierDraft, setIdentifier] = useState<string | null>(null);
  const [secretDraft, setSecret] = useState<string | null>(null);
  const identifier = identifierDraft ?? saved.identifier;
  const secret = secretDraft ?? saved.key;
  const [amountOverride, setAmountOverride] = useState<string | null>(null);
  const selectionTotal = useMemo(
    () =>
      selectedServices.reduce(
        (total, service) => total + BigInt(service.price),
        0n,
      ),
    [selectedServices],
  );
  const requestedAmount =
    selected && prefilledServiceCode === selected.code
      ? searchParams.get('amount')
      : null;
  const validPrefilledAmount =
    selected &&
    requestedAmount !== null &&
    validateAmountInput(requestedAmount, BigInt(selected.price)) === null
      ? requestedAmount
      : null;
  const amount =
    amountOverride ??
    (selected
      ? validPrefilledAmount ?? toAmountInput(selected.price)
      : selectedServices.length > 0
        ? toAmountInput(String(selectionTotal))
        : '');
  const amountMinimum = selected ? BigInt(selected.price) : selectionTotal;
  const amountError =
    selectedServices.length > 0 ? validateAmountInput(amount, amountMinimum) : null;
  const [walletBalance, setWalletBalance] = useState<bigint | null>(null);
  const [expiryChoice, setExpiryChoice] = useState<ExpiryChoice>(30);
  const [customExpiry, setCustomExpiry] = useState('');
  const [generatedKey, setGeneratedKey] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [sponsored, setSponsored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [xlmSwapQuote, setXlmSwapQuote] = useState<Awaited<
    ReturnType<typeof quoteXlmForUsdc>
  > | null>(null);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const [batchSummary, setBatchSummary] = useState<{
    succeeded: string[];
    failed: { label: string; error: string }[];
  } | null>(null);
  const toast = useToast();
  const { t, locale } = useLocaleContext();
  const txStatus = useTransactionStatus();

  const trustline = useUsdcTrustline();

  useEffect(() => {
    if (!wallet) return;
    let ignore = false;
    (async () => {
      try {
        const balance = await usdc.balance(wallet);
        if (!ignore) setWalletBalance(balance);
      } catch {
        if (!ignore) setWalletBalance(null);
      }
    })();
    return () => {
      ignore = true;
    };
  }, [wallet]);

  const baseAmount = useMemo(() => {
    if (selectedServices.length > 1) return selectionTotal;
    try {
      const v = toBaseUnits(amount);
      return v > 0n ? v : null;
    } catch {
      return null;
    }
  }, [amount, selectedServices.length, selectionTotal]);

  const [quote, setQuote] = useState<{ amount: bigint; fee: bigint; net: bigint } | null>(null);
  useEffect(() => {
    if (baseAmount === null) return;
    let ignore = false;
    const timer = setTimeout(async () => {
      try {
        const [fee, net] = await voucher.quote(baseAmount);
        if (!ignore) setQuote({ amount: baseAmount, fee: BigInt(fee), net: BigInt(net) });
      } catch {
        // A quote is a convenience; funding still validates on chain.
      }
    }, 300);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [baseAmount]);
  const currentQuote = quote && quote.amount === baseAmount ? quote : null;
  const canSwapWithXlm = isTestnet && Boolean(config.usdcIssuer);
  const fundingExpiresAt = expiresAtFor(expiryChoice, customExpiry);

  const feeRequestKey =
    wallet && baseAmount !== null && !amountError && selectedServices.length > 0
      ? `${wallet}:${selectedServices.map((service) => `${service.code}:${selectedServices.length === 1 ? baseAmount : service.price}`).join(',')}:${expiryChoice}:${customExpiry}`
      : null;
  const [networkFee, setNetworkFee] = useState<{
    key: string;
    fee: bigint | null;
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    if (!wallet || !feeRequestKey || baseAmount === null) return;

    let ignore = false;
    const timer = setTimeout(async () => {
      try {
        const expiresAt = expiresAtFor(expiryChoice, customExpiry);
        if (expiresAt === null) {
          setNetworkFee({ key: feeRequestKey, fee: null, failed: true });
          return;
        }
        const estimates = await Promise.all(
          selectedServices.map((service) =>
            voucher.estimateCreateFee({
              funder: wallet,
              beneficiaryRef: '00'.repeat(32),
              provider: address,
              serviceCode: service.code,
              amount:
                selectedServices.length === 1 ? baseAmount : BigInt(service.price),
              expiresAt,
            }),
          ),
        );
        if (!ignore) {
          setNetworkFee({
            key: feeRequestKey,
            fee: estimates.reduce((total, estimate) => total + estimate, 0n),
            failed: false,
          });
        }
      } catch {
        if (!ignore) setNetworkFee({ key: feeRequestKey, fee: null, failed: true });
      }
    }, 350);

    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [address, baseAmount, customExpiry, expiryChoice, feeRequestKey, selectedServices, wallet]);

  const currentNetworkFee = networkFee?.key === feeRequestKey ? networkFee : null;
  const networkFeeText = !wallet
    ? 'Connect wallet to estimate'
    : !feeRequestKey
      ? 'Enter a valid amount to estimate'
      : currentNetworkFee?.failed
        ? 'Estimate unavailable'
        : currentNetworkFee?.fee !== null && currentNetworkFee?.fee !== undefined
          ? `${formatXlm(currentNetworkFee.fee)} XLM`
          : 'Estimating…';

  useEffect(() => {
    let ignore = false;

    async function loadQuote() {
      if (!wallet || !selected || baseAmount === null || !canSwapWithXlm) {
        if (!ignore) setXlmSwapQuote(null);
        return;
      }

      try {
        const balance = await usdc.balance(wallet).catch(() => 0n);
        if (balance >= baseAmount) {
          if (!ignore) setXlmSwapQuote(null);
          return;
        }
        const nextQuote = await quoteXlmForUsdc(baseAmount - balance, 100);
        if (!ignore) setXlmSwapQuote(nextQuote);
      } catch {
        if (!ignore) setXlmSwapQuote(null);
      }
    }

    void loadQuote();
    return () => {
      ignore = true;
    };
  }, [baseAmount, canSwapWithXlm, selected, wallet]);

  const reviewAmount = baseAmount === null ? '—' : formatUsdc(baseAmount);
  const reviewFee = currentQuote ? formatUsdc(currentQuote.fee) : '—';
  const reviewNet = currentQuote ? formatUsdc(currentQuote.net) : '—';
  const insufficientUsdcBalance =
    wallet !== null &&
    baseAmount !== null &&
    walletBalance !== null &&
    walletBalance < baseAmount;
  const missingUsdcForFunding =
    wallet !== null && baseAmount !== null && walletBalance !== null && insufficientUsdcBalance;
  const usdcShortfall =
    missingUsdcForFunding ? baseAmount - walletBalance : null;
  let sponsorAmount = 0n;
  try {
    sponsorAmount = toBaseUnits(amount);
  } catch {
    // Incomplete/invalid amounts cannot opt into sponsorship.
  }
  const canSponsor =
    sponsorshipAvailable() &&
    selectedServices.length === 1 &&
    sponsorAmount > 0n &&
    sponsorAmount <= SPONSOR_MAX_AMOUNT &&
    walletBalance !== null &&
    walletBalance >= sponsorAmount;
  const useSponsor = sponsored;
  const maskedSecret = secret
    ? secret.length <= 8
      ? '••••'
      : `${secret.slice(0, 4)}••••${secret.slice(-4)}`
    : '—';

  const customExpiresAt =
    expiryChoice === 'custom' ? expiresAtFor('custom', customExpiry) : null;
  const expirySummary =
    expiryChoice === 'custom'
      ? customExpiresAt === null
        ? 'the end of the date you choose'
        : `the end of ${formatDate(new Date(customExpiresAt * 1000))}`
      : `${expiryChoice} days`;

  async function fund() {
    if (!wallet) return void connect();
    if (selectedServices.length === 0) return;
    if (useSponsor && !canSponsor) {
      toast.error(
        'Sponsored funding requires one voucher up to 100 USDC and enough USDC in your wallet.',
      );
      return;
    }

    if (trustline.status === 'missing') return;

    const expiresAt = expiresAtFor(expiryChoice, customExpiry);
    if (expiresAt === null) {
      toast.error('Choose the date the patient must attend by.');
      return;
    }
    if (expiresAt <= Math.floor(Date.now() / 1000)) {
      toast.error('The expiry date must be in the future.');
      return;
    }

    let singleAmount: bigint | null = null;
    if (selected) {
      if (amountError) {
        toast.error(amountError);
        return;
      }
      singleAmount = toBaseUnits(amount);
    }

    setBusy(true);
    setBatchSummary(null);
    const requests = selectedServices.map((service) => ({
      funder: wallet,
      beneficiaryRef: identifier,
      provider: address,
      serviceCode: service.code,
      amount: singleAmount ?? BigInt(service.price),
      expiresAt,
    }));

    const succeeded: string[] = [];
    const successfulTxs: { hash: string; id: string | null }[] = [];
    const failed: { label: string; error: string }[] = [];

    try {
      const ref = await beneficiaryRef(identifier, secret);
      await localIdentity.save(saved.selectedNickname || 'Saved patient', identifier, secret);

      for (let i = 0; i < requests.length; i++) {
        const base = requests[i];
        const service = selectedServices[i];
        if (!base || !service) continue;
        const request = { ...base, beneficiaryRef: ref };
        setBatchProgress({
          current: i + 1,
          total: requests.length,
          label: service.label,
        });

        try {
          let missingUsdc = 0n;
          if (requests.length === 1 && canSwapWithXlm) {
            const held = await usdc.balance(wallet).catch(() => 0n);
            if (held < request.amount) missingUsdc = request.amount - held;
          }
          if (useSponsor && missingUsdc > 0n) {
            throw new Error(
              'Sponsored funding requires enough USDC; XLM swaps are not sponsored.',
            );
          }
          const res =
            missingUsdc > 0n
              ? await voucher.createWithXlmSwap(
                  { ...request, swapAmount: missingUsdc },
                  signTransaction,
                  100,
                )
              : await voucher.create(request, signTransaction, useSponsor);
          const balance = await usdc.balance(wallet).catch(() => null);
          if (balance !== null) setWalletBalance(balance);

          let newId: string | null = null;
          if (typeof res.returnValue === 'bigint' || typeof res.returnValue === 'number') {
            newId = String(res.returnValue);
            succeeded.push(newId);
            successfulTxs.push({ hash: res.hash, id: newId });
            void invalidateVouchers(newId);
          } else {
            successfulTxs.push({ hash: res.hash, id: null });
            void invalidateVouchers();
          }
          trackEvent('voucher_funded');
        } catch (err) {
          const message = humaniseError(err, VOUCHER_ERRORS);
          failed.push({
            label: service.label,
            error: message,
          });
          setBatchProgress(null);
          setBatchSummary({ succeeded, failed });
          if (succeeded.length > 0) clearCheckoutDraft(address);
          toast.error(
            `Funded ${succeeded.length} of ${requests.length} service${requests.length === 1 ? '' : 's'} before ${service.label} failed: ${message}`,
          );
          return;
        }
      }

      setBatchProgress(null);
      setBatchSummary({ succeeded, failed });
      const firstId = succeeded[0];
      const lastHash = successfulTxs.at(-1)?.hash ?? null;
      toast.success(
        <>
          {requests.length === 1 ? 'Voucher funded.' : `${succeeded.length} vouchers funded.`}
          {firstId && (
            <>
              {' '}
              <DetailLink detail={{ kind: 'voucher', id: firstId }} className="underline underline-offset-2">
                Open voucher #{firstId}
              </DetailLink>{' '}
              ·{' '}
            </>
          )}
          {lastHash && <ExplorerLink href={explorerTx(lastHash)}>View transaction</ExplorerLink>}
        </>,
      );
    } catch (err) {
      const message = humaniseError(err, VOUCHER_ERRORS);
      setBatchProgress(null);
      setBatchSummary({ succeeded, failed: [{ label: 'Funding', error: message }] });
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="h-fit space-y-4 p-5">
      <h2 className="font-medium">Fund care</h2>

      {batchProgress && (
        <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] p-3 text-sm">
          <div className="flex items-center justify-between text-xs text-[var(--color-ink-soft)]">
            <span>Funding {batchProgress.label}…</span>
            <span className="mono font-medium">
              {batchProgress.current} of {batchProgress.total}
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
              Funded {batchSummary.succeeded.length} voucher
              {batchSummary.succeeded.length === 1 ? '' : 's'} successfully (
              {batchSummary.succeeded.map((id) => `#${id}`).join(', ')}).
            </Alert>
          )}
          {batchSummary.failed.length > 0 && (
            <Alert>
              Failed to fund {batchSummary.failed.length} service
              {batchSummary.failed.length === 1 ? '' : 's'}:{' '}
              {batchSummary.failed
                .map((failure) => `${failure.label} (${failure.error})`)
                .join(', ')}.
            </Alert>
          )}
        </div>
      )}

      {selectedServices.length === 0 && !reviewing && (
        <p className="text-sm text-[var(--color-ink-soft)]">
          Choose one or more services to fund.
        </p>
      )}

      {selectedServices.length > 0 && !reviewing && (
        <>
          <Field label="Selected services">
            <div className="space-y-2">
              {selectedServices.map((service) => (
                <div key={service.code} className="flex items-center justify-between gap-3">
                  <span className="text-sm">{service.label}</span>
                  <span className="mono text-sm">${formatUsdc(service.price)}</span>
                </div>
              ))}
              <div className="flex items-center justify-between gap-3 border-t border-[var(--color-line)] pt-2 text-sm font-medium">
                <span>Total</span>
                <span className="mono">${formatUsdc(selectionTotal)}</span>
              </div>
            </div>
          </Field>

          <SavedPatientControls
            identifier={identifier}
            keyValue={secret}
            onSelect={(patient) => {
              setIdentifier(patient?.identifier ?? '');
              setSecret(patient?.key ?? '');
            }}
          />

          <label className="block">
            <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
              Patient reference
            </span>
            <input
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="e.g. clinic card number"
              className="mt-1 w-full rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
            />
          </label>

          <label className="block">
            <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
              Secret key (32+ characters)
            </span>
            <div className="mt-1 flex gap-2">
              <input
                type={generatedKey ? 'text' : 'password'}
                value={secret}
                onChange={(e) => {
                  setSecret(e.target.value);
                  setGeneratedKey(false);
                }}
                placeholder="stays on this device"
                className="mono min-w-0 flex-1 rounded-lg border border-[var(--color-line)] px-3 py-2 text-xs"
              />
              <Button
                variant="ghost"
                onClick={() => {
                  setSecret(generateKey());
                  setGeneratedKey(true);
                }}
              >
                Generate
              </Button>
            </div>
            <span className="mt-1 block text-xs text-[var(--color-ink-soft)]">
              Used to derive an opaque reference. Never sent anywhere, and never
              written to the ledger.
            </span>
          </label>

          {generatedKey && (
            <Alert kind="info">
              This key is the only way to look up this patient&apos;s care history
              later. Save the patient on this browser or keep a separate backup;
              the key cannot be recovered.
            </Alert>
          )}

          <label className="block">
            <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
              Amount (USDC)
            </span>
            <input
              value={amount}
              onChange={(e) => setAmountOverride(e.target.value)}
              inputMode="decimal"
              readOnly={selectedServices.length > 1}
              aria-invalid={Boolean(amountError)}
              aria-describedby={amountError ? 'clinic-amount-error' : undefined}
              className={`mono mt-1 w-full rounded-lg border px-3 py-2 text-sm ${amountError ? 'border-red-500' : 'border-[var(--color-line)]'}`}
            />
            {amountError ? (
              <span id="clinic-amount-error" className="mt-1 block text-xs text-red-600">
                {amountError}
              </span>
            ) : selectedServices.length > 0 ? (
              <span className="mt-1 block text-xs text-[var(--color-ink-soft)]">
                Minimum ${formatUsdc(amountMinimum)}. Up to 7 decimal places.
              </span>
            ) : null}
            <div className="mt-2 flex items-center justify-between gap-3 text-xs">
              <span className="text-[var(--color-ink-soft)]">
                Wallet USDC balance:{' '}
                {wallet ? (
                  walletBalance === null ? '—' : `$${formatUsdc(walletBalance)}`
                ) : (
                  'Connect wallet'
                )}
              </span>
              {usdcShortfall !== null && (
                <span className="font-medium text-red-600">
                  Need ${formatUsdc(usdcShortfall)} more
                </span>
              )}
            </div>
            {currentQuote && (
              <span className="mt-1 block text-xs text-[var(--color-ink-soft)]">
                Clinic receives ${formatUsdc(currentQuote.net)} after a $
                {formatUsdc(currentQuote.fee)} protocol fee. Refunds are free.
              </span>
            )}
            <span role="status" className="mt-1 block text-xs text-[var(--color-ink-soft)]">
              Estimated network fee: {networkFeeText}
            </span>
            {xlmSwapQuote && (
              <span className="mt-2 block rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                XLM swap: {formatXlm(xlmSwapQuote.xlmCost)} XLM quoted to buy{' '}
                {formatUsdc(xlmSwapQuote.usdcAmount)} USDC, with a 1% slippage cap of{' '}
                {formatXlm(xlmSwapQuote.maxXlm)} XLM before the transaction aborts.
              </span>
            )}
            {!xlmSwapQuote && insufficientUsdcBalance && (
              <span className="mt-2 block text-xs text-red-600">
                Not enough USDC in your wallet for this. You need ${formatUsdc(usdcShortfall ?? 0n)} more.
              </span>
            )}
          </label>

          <label className="block">
            <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
              Patient must attend within
            </span>
            <select
              value={expiryChoice}
              onChange={(e) => setExpiryChoice(e.target.value as ExpiryChoice)}
              className="mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
            >
              {EXPIRY_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  {d} days
                </option>
              ))}
              <option value="custom">Custom date</option>
            </select>
          </label>

          {expiryChoice === 'custom' && (
            <div>
              <label className="block">
                <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
                  Expiry date
                </span>
                <input
                  type="date"
                  value={customExpiry}
                  min={minExpiryDate()}
                  onChange={(e) => setCustomExpiry(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
                />
              </label>
              <span className="mt-1 block text-xs text-[var(--color-ink-soft)]">
                The voucher is valid through this date (UTC). The contract
                accepts any date in the future.
              </span>
            </div>
          )}

          <TestUsdc compact trustlineHint={false} />

          {trustline.status === 'missing' && (
            <Alert kind="info">
              <p>
                A trustline is your wallet agreeing to hold USDC — press{' '}
                <strong>Add USDC</strong> and approve the one-time request in
                your wallet.
              </p>
              <Button
                className="mt-3"
                disabled={trustline.adding}
                onClick={() => void trustline.add()}
              >
                {trustline.adding ? 'Check your wallet…' : 'Add USDC'}
              </Button>
            </Alert>
          )}
          {sponsorshipAvailable() && (
            <div className="space-y-2 text-sm">
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={useSponsor}
                  disabled={(!canSponsor && !sponsored) || busy}
                  onChange={(event) => setSponsored(event.target.checked)}
                />
                <span>Request sponsored fees (first voucher)</span>
              </label>
              <p className="text-xs text-[var(--color-ink-soft)]">
                Testnet only: one voucher up to 100 USDC, with fees up to 1 XLM.
                You still need an active account and enough USDC. The sponsor checks
                eligibility. If declined, you can turn this off to pay fees with XLM.
              </p>
            </div>
          )}

          <TestUsdc compact />

          {trustline.status === 'ready' && trustline.balance !== null && (
            <p className="text-sm">
              USDC balance:{' '}
              <span className="mono font-medium">
                ${formatUsdc(trustline.balance)}
              </span>
            </p>
          )}

          {trustline.balance !== null &&
            baseAmount !== null &&
            trustline.balance < baseAmount && (
              <Alert>
                Your USDC balance is ${formatUsdc(trustline.balance)}, below
                the ${formatUsdc(baseAmount)} voucher amount. Top up before
                funding.
              </Alert>
            )}

          {trustline.status !== 'missing' && (
            <Button
              onClick={() => {
                if (!wallet) {
                  connect();
                  return;
                }
                setReviewing(true);
              }}
              disabled={
                busy ||
                trustline.status === 'checking' ||
                (insufficientUsdcBalance && !xlmSwapQuote)
              }
              className="w-full"
            >
              {busy
                ? 'Confirming…'
                : wallet
                  ? xlmSwapQuote && selectedServices.length === 1
                    ? 'Swap XLM & fund voucher'
                    : `Fund ${selectedServices.length === 1 ? 'voucher' : `${selectedServices.length} vouchers`}`
                  : 'Connect wallet'}
            </Button>
          )}

          {selected && baseAmount !== null && !useSponsor && (
            <Sep7FundPanel
              amount={baseAmount}
              expiresAt={fundingExpiresAt}
              provider={address}
              serviceCode={selected.code}
              identifier={identifier}
              secret={secret}
              walletAddress={wallet}
              onFunded={({ hash }) => {
                void invalidateVouchers();
                trackEvent('voucher_funded');
                toast.success(
                  <>
                    Voucher funded from a SEP-7 wallet.{' '}
                    <ExplorerLink href={explorerTx(hash)}>View transaction</ExplorerLink>
                  </>,
                );
              }}
            />
          )}

          <p className="text-xs leading-relaxed text-[var(--color-ink-soft)]">
            Funds are escrowed by the contract at{' '}
            <CopyValue
              value={config.contracts.voucher}
              chars={4}
              label="contract id"
            />{' '}
            and released to the clinic only after an attester confirms delivery.
            Unclaimed vouchers are refundable after {expirySummary}.
          </p>
        </>
      )}

      {selectedServices.length > 0 && reviewing && (
        <div className="space-y-4">
          <div>
            <h3 className="text-lg font-medium">Review funding</h3>
            <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
              Check the details below before signing{' '}
              {selectedServices.length === 1 ? 'the voucher' : `${selectedServices.length} vouchers`}.
            </p>
          </div>

          <dl className="space-y-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-canvas)] p-4 text-sm">
            <div className="flex items-start justify-between gap-3">
              <dt className="text-[var(--color-ink-soft)]">Clinic</dt>
              <dd className="text-end font-medium">{provider.name}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-[var(--color-ink-soft)]">Services</dt>
              <dd className="text-end font-medium">
                {selectedServices
                  .map((service) => `${service.label} · $${formatUsdc(service.price)}`)
                  .join(', ')}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-[var(--color-ink-soft)]">Patient reference</dt>
              <dd className="text-end font-medium">{identifier || 'Not set'}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-[var(--color-ink-soft)]">Patient key</dt>
              <dd className="mono text-end font-medium">{maskedSecret}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-[var(--color-ink-soft)]">Amount</dt>
              <dd className="mono text-end font-medium">${reviewAmount}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-[var(--color-ink-soft)]">Protocol fee</dt>
              <dd className="mono text-end font-medium">${reviewFee}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-[var(--color-ink-soft)]">Network fee</dt>
              <dd className="mono text-end font-medium">{networkFeeText}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-[var(--color-ink-soft)]">Clinic payout</dt>
              <dd className="mono text-end font-medium">${reviewNet}</dd>
            </div>
            {xlmSwapQuote && (
              <div className="flex items-start justify-between gap-3">
                <dt className="text-[var(--color-ink-soft)]">Paid in XLM</dt>
                <dd className="mono text-end font-medium">
                  up to {formatXlm(xlmSwapQuote.maxXlm)} XLM for {formatUsdc(xlmSwapQuote.usdcAmount)}{' '}
                  USDC
                </dd>
              </div>
            )}
            <div className="flex items-start justify-between gap-3">
              <dt className="text-[var(--color-ink-soft)]">Expires</dt>
              <dd className="text-end font-medium">{expirySummary}</dd>
            </div>
          </dl>

          {useSponsor && (
            <Alert kind="info">
              Requesting sponsored transaction fees. Your signed funding transaction
              is sent to the sponsor; your patient identifier and secret key stay here.
              A declined request will not fall back to charging your XLM.
            </Alert>
          )}

          <div className="flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={() => setReviewing(false)}>
              Back
            </Button>
            <Button
              className="flex-1"
              onClick={() => void fund()}
              disabled={busy || (insufficientUsdcBalance && !xlmSwapQuote)}
            >
              {busy ? 'Confirming…' : 'Confirm'}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
