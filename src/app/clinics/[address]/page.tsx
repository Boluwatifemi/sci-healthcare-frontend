'use client';

import { BASE_FEE, StrKey } from '@stellar/stellar-sdk';
import { DetailLink } from '@/components/DetailLink';
import { LocalEstimate } from '@/components/LocalEstimate';
import { notFound, useSearchParams } from 'next/navigation';
import { use, useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';

import { ApiError, type Service } from '@/lib/api';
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
import {
  invalidateVouchers,
  useProvider,
  useProviderStats,
  useUsdcTrustline,
  useVouchers,
} from '@/lib/hooks';
import { useSavedIdentity } from '@/lib/useSavedIdentity';
import { config, explorerTx, isTestnet } from '@/lib/config';
import {
  decodeTransactionDetails,
  type DecodedTransactionDetails,
} from '@/lib/decode-transaction';
import { humaniseError, VOUCHER_ERRORS } from '@/lib/errors';
import {
  EXPIRY_OPTIONS,
  expiresAtFor,
  minExpiryDate,
  type ExpiryChoice,
} from '@/lib/expiry';
import { registry, usdc, voucher } from '@/lib/protocol';
import {
  generatePresenceSecret,
  presenceCommitment,
  savePresenceSecret,
} from '@/lib/presence-proof';
import {
  quoteXlmForUsdc,
  RETRY_FEE_MULTIPLIER,
  TransactionTimeoutError,
  type RestoreFootprintSignContext,
} from '@/lib/stellar';
import { sponsorshipAvailable, SPONSOR_MAX_AMOUNT } from '@/lib/sponsorship';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { clinicDirectionsLinks } from '@/lib/maps';
import { useWallet } from '@/lib/wallet';
import { SavedPatientControls } from '@/components/SavedPatientControls';
import { SecretKeyInput } from '@/components/SecretKeyInput';
import { Sep7FundPanel } from '@/components/Sep7FundPanel';
import { TestUsdc } from '@/components/TestUsdc';
import { CopyValue } from '@/components/CopyValue';
import { useToast } from '@/components/Toast';
import { Alert, Button, Card, ExplorerLink, Field } from '@/components/ui';
import { SkeletonDetail } from '@/components/Skeleton';
import { FavouriteButton } from '@/components/FavouriteButton';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import { ClinicMetadataLink } from '@/components/ClinicMetadataLink';
import { clinicMetadataUrl } from '@/lib/clinic-metadata';
import {
  saveCheckoutDraft,
  loadCheckoutDraft,
  clearCheckoutDraft,
  type CheckoutDraft,
} from '@/lib/checkout-draft';
import { setTransactionStatus, useTransactionStatus } from '@/lib/pending-tx';

const STATUS_BADGES: Record<string, { label: string; className: string }> = {
  Active: {
    label: 'Verified',
    className: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  },
  PendingVerification: {
    label: 'Pending verification',
    className: 'bg-amber-50 text-amber-800 ring-amber-200',
  },
  Suspended: {
    label: 'Suspended',
    className: 'bg-rose-50 text-rose-800 ring-rose-200',
  },
  Retired: {
    label: 'Retired',
    className: 'bg-slate-50 text-slate-700 ring-slate-200',
  },
};

const UNKNOWN_STATUS = {
  label: 'Unknown',
  className: 'bg-slate-100 text-slate-700 ring-slate-200',
};

function isValidAddress(value: string): boolean {
  return StrKey.isValidEd25519PublicKey(value);
}

export default function ClinicPage({
  params,
}: {
  params: Promise<{ address: string }>;
}) {
  const { address } = use(params);
  const { address: wallet, signTransaction, connect } = useWallet();
  const { t, locale } = useLocaleContext();
  const searchParams = useSearchParams();

  // Validate the route parameter before it reaches any API or contract call.
  if (!isValidAddress(address)) notFound();

  const {
    provider,
    error: loadError,
    rawError: loadRawError,
  } = useProvider(address);
  const { stats: providerStats } = useProviderStats(address);
  const serviceParam = searchParams.get('service');
  const prefilledServiceCode =
    serviceParam && /^\d+$/.test(serviceParam) ? Number(serviceParam) : null;
  const prefilledService = provider?.services.find(
    (service) =>
      service.code === prefilledServiceCode && service.active !== false,
  );

  const [selectedCodesOverride, setSelectedCodesOverride] = useState<
    number[] | null
  >(null);
  const firstActive =
    provider?.services.find((s) => s.active !== false) ?? null;
  const selectedCodes = useMemo(
    () =>
      selectedCodesOverride ??
      (prefilledService
        ? [prefilledService.code]
        : firstActive
          ? [firstActive.code]
          : []),
    [selectedCodesOverride, prefilledService, firstActive],
  );

  const setSelectedCodes = (update: (current: number[]) => number[]) =>
    setSelectedCodesOverride(update(selectedCodes));

  const selectedServices = useMemo(() => {
    if (!provider) return [] as Service[];
    return provider.services.filter((service) =>
      selectedCodes.includes(service.code),
    );
  }, [provider, selectedCodes]);
  const selected = selectedServices.length === 1 ? selectedServices[0] : null;

  const saved = useSavedIdentity();
  // null until the user types, so the saved values show through.
  const [identifierDraft, setIdentifier] = useState<string | null>(null);
  const [secretDraft, setSecret] = useState<string | null>(null);
  const identifier = identifierDraft ?? saved.identifier;
  const secret = secretDraft ?? saved.key;
  const [amountOverride, setAmountOverride] = useState<string | null>(null);

  const [existingDraftOnMount] = useState<CheckoutDraft | null>(() => {
    if (typeof window === 'undefined') return null;
    return loadCheckoutDraft(address);
  });
  const [draftDismissed, setDraftDismissed] = useState(false);
  const isDraftVisible = Boolean(
    existingDraftOnMount &&
    existingDraftOnMount.selectedCodes.length > 0 &&
    !draftDismissed,
  );

  const restoreDraft = () => {
    if (!existingDraftOnMount) return;
    setSelectedCodesOverride(existingDraftOnMount.selectedCodes);
    setAmountOverride(existingDraftOnMount.amountOverride);
    setExpiryChoice(existingDraftOnMount.expiryChoice);
    setCustomExpiry(existingDraftOnMount.customExpiry);
    if (existingDraftOnMount.patientNickname) {
      void localIdentity.select(existingDraftOnMount.patientNickname);
    }
    setDraftDismissed(true);
    toast.success(t('checkoutDraft.restoredMessage'));
  };

  const discardDraft = () => {
    setDraftDismissed(true);
    clearCheckoutDraft(address);
  };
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
      ? (validPrefilledAmount ?? toAmountInput(selected.price))
      : selectedServices.length > 0
        ? toAmountInput(String(selectionTotal))
        : '');
  const amountMinimum = selected ? BigInt(selected.price) : selectionTotal;
  const amountError =
    selectedServices.length > 0
      ? validateAmountInput(amount, amountMinimum)
      : null;
  const [walletBalance, setWalletBalance] = useState<bigint | null>(null);
  const [expiryChoice, setExpiryChoice] = useState<ExpiryChoice>(30);
  const [customExpiry, setCustomExpiry] = useState('');
  const [generatedKey, setGeneratedKey] = useState(false);
  // #285: an optional code the patient must bring to the clinic.
  const [requirePresence, setRequirePresence] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [decodedTx, setDecodedTx] = useState<{
    key: string;
    details: DecodedTransactionDetails | null;
  } | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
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
  const txStatus = useTransactionStatus();

  // The wallet's USDC trustline (#1): checked on connect, before the fund
  // button is offered, so funding never dies at signing with a raw token
  // error. `missing` swaps the fund button for a one-click fix.
  const trustline = useUsdcTrustline();

  useEffect(() => {
    if (!address) return;
    if (isDraftVisible) return;

    if (selectedCodes.length > 0) {
      saveCheckoutDraft(address, {
        selectedCodes,
        amountOverride,
        expiryChoice,
        customExpiry,
        patientNickname: saved.selectedNickname,
      });
    }
  }, [
    address,
    selectedCodes,
    amountOverride,
    expiryChoice,
    customExpiry,
    saved.selectedNickname,
    isDraftVisible,
  ]);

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

  // Track record for funders: how many vouchers this clinic has settled. The
  // count is filtered server-side, so it stays right as the list grows, and
  // it simply goes unrendered if the indexer cannot answer. One row is enough
  // for a total — clinic connections are often metered.
  const {
    total: settledCount,
    isLoading: loadingSettled,
    error: settledError,
  } = useVouchers({ provider: address, status: 'Settled', limit: 1 });

  // Capacity (#284): read from the registry and the voucher contract, not
  // the indexer, so a funder's money is never sent to a clinic the contract
  // will refuse.
  const { data: capacity } = useSWR(['registry:capacity', address], () =>
    registry.capacity(address),
  );
  const { data: exposure } = useSWR(['voucher:exposure', address], () =>
    voucher.exposure(address),
  );
  const openVouchers = exposure?.vouchers ?? null;
  const clinicFull =
    capacity !== undefined &&
    capacity > 0 &&
    openVouchers !== null &&
    openVouchers >= capacity;

  // Upcoming price changes (#282): the contract keeps the scheduled price,
  // so funders can be warned before it lands.
  const serviceCodeKey = (provider?.services ?? [])
    .map((service) => service.code)
    .join(',');
  const { data: upcomingPrices } = useSWR(
    provider && serviceCodeKey
      ? ['registry:upcoming', address, serviceCodeKey]
      : null,
    async () => {
      const entries = await Promise.all(
        (provider?.services ?? []).map(
          async (service) =>
            [
              service.code,
              await registry.upcomingPrice(address, service.code),
            ] as const,
        ),
      );
      return Object.fromEntries(
        entries.filter(([, change]) => change.price > 0n),
      );
    },
  );

  // The amount as base units, or null while the field is not a number.
  // Taken from `amount` — the typed override for a single service, the
  // basket total otherwise (the field is read-only there) — because that is
  // exactly what `fund()` signs: the quote, the review screen, the balance
  // warning and the disabled state must all describe the same number.
  const baseAmount = useMemo(() => {
    if (selectedServices.length > 1) return selectionTotal;
    try {
      const v = toBaseUnits(amount);
      return v > 0n ? v : null;
    } catch {
      return null;
    }
  }, [amount, selectedServices.length, selectionTotal]);

  function toggleService(service: Service) {
    setSelectedCodes((current) => {
      const exists = current.includes(service.code);
      if (exists) return current.filter((code) => code !== service.code);
      return [...current, service.code];
    });
    setAmountOverride(null);
    setBatchSummary(null);
  }

  // What the clinic actually receives, read from the contract so the fee
  // shown is the fee charged. Kept with the amount it was quoted for, so a
  // stale quote is never shown against a newer amount.
  const [quote, setQuote] = useState<{
    amount: bigint;
    fee: bigint;
    net: bigint;
  } | null>(null);
  useEffect(() => {
    if (baseAmount === null) return;
    let ignore = false;
    const timer = setTimeout(async () => {
      try {
        const [fee, net] = await voucher.quote(baseAmount);
        if (!ignore)
          setQuote({ amount: baseAmount, fee: BigInt(fee), net: BigInt(net) });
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
                selectedServices.length === 1
                  ? baseAmount
                  : BigInt(service.price),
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
        if (!ignore)
          setNetworkFee({ key: feeRequestKey, fee: null, failed: true });
      }
    }, 350);

    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [
    address,
    baseAmount,
    customExpiry,
    expiryChoice,
    feeRequestKey,
    selectedServices,
    wallet,
  ]);

  // The call the wallet is about to sign, decoded from the envelope itself
  // (#334). Keyed by what it was built from, so details of an earlier draft
  // are never shown beside a newer one, and built only once the panel is
  // opened, because it costs a simulation. `details` is null when it could not
  // be built; the panel then says so instead of showing stand-in values.
  const decodeService = selectedServices[0] ?? null;
  const decodeKey =
    reviewing && wallet && !requirePresence && feeRequestKey && decodeService
      ? `${feeRequestKey}:${identifier}:${secret}`
      : null;
  useEffect(() => {
    if (!detailsOpen || !decodeKey || !wallet) return;
    if (!decodeService || baseAmount === null) return;
    const expiresAt = expiresAtFor(expiryChoice, customExpiry);
    if (expiresAt === null) return;
    let ignore = false;
    void (async () => {
      let details: DecodedTransactionDetails | null = null;
      try {
        const prepared = await voucher.prepareCreate(
          {
            funder: wallet,
            beneficiaryRef: await beneficiaryRef(identifier, secret),
            provider: address,
            serviceCode: decodeService.code,
            amount:
              selectedServices.length === 1
                ? baseAmount
                : BigInt(decodeService.price),
            expiresAt,
          },
          wallet,
        );
        details = await decodeTransactionDetails(prepared.xdr);
      } catch {
        // Reported in the panel; funding still validates on chain.
      }
      if (!ignore) setDecodedTx({ key: decodeKey, details });
    })();
    return () => {
      ignore = true;
    };
  }, [
    address,
    baseAmount,
    customExpiry,
    decodeKey,
    decodeService,
    detailsOpen,
    expiryChoice,
    identifier,
    secret,
    selectedServices.length,
    wallet,
  ]);
  const currentDecoded =
    decodeKey !== null && decodedTx?.key === decodeKey ? decodedTx : null;
  const decodedCall = currentDecoded?.details?.operations[0] ?? null;

  const currentNetworkFee =
    networkFee?.key === feeRequestKey ? networkFee : null;
  const networkFeeText = !wallet
    ? 'Connect wallet to estimate'
    : !feeRequestKey
      ? 'Enter a valid amount to estimate'
      : currentNetworkFee?.failed
        ? 'Estimate unavailable'
        : currentNetworkFee?.fee !== null &&
            currentNetworkFee?.fee !== undefined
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
    wallet !== null &&
    baseAmount !== null &&
    walletBalance !== null &&
    insufficientUsdcBalance;
  const usdcShortfall = missingUsdcForFunding
    ? baseAmount - walletBalance
    : null;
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

  // A custom expiry is described by the date it resolves to, so the funder
  // reads the voucher's last valid day rather than the picker's raw value.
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
    // The contract would reject this with ProviderAtCapacity (#25); say so
    // before the wallet is asked to sign.
    if (clinicFull) {
      toast.error(t('clinic.capacityFullFunders'));
      return;
    }
    if (useSponsor && !canSponsor) {
      toast.error(
        'Sponsored funding requires one voucher up to 100 USDC and enough USDC in your wallet.',
      );
      return;
    }

    // Belt and braces: the review screen and the fund button are both hidden
    // without a trustline, but funding a wallet that cannot hold USDC would
    // only fail at signing.
    if (trustline.status === 'missing') return;

    // A preset window is counted from now; a custom date is the last second
    // of the day the funder picked. Checked once, before anything is signed,
    // and shared by every voucher in the basket.
    const expiresAt = expiresAtFor(expiryChoice, customExpiry);
    if (expiresAt === null) {
      toast.error('Choose the date the patient must attend by.');
      return;
    }
    if (expiresAt <= Math.floor(Date.now() / 1000)) {
      toast.error('The expiry date must be in the future.');
      return;
    }

    // One service: the funder may pay above the listed price, never below.
    // A basket of several funds each service at its listed price.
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
      await localIdentity.save(
        saved.selectedNickname || 'Saved patient',
        identifier,
        secret,
      );

      const wrappedSign = async (
        xdr: string,
        context?: RestoreFootprintSignContext,
      ) => {
        setTransactionStatus('signing');
        const signed = await signTransaction(xdr, context);
        setTransactionStatus('submitting');
        return signed;
      };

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
          // A single voucher the wallet cannot cover in USDC buys the rest
          // with XLM in the same transaction (#27); a basket uses USDC only.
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
          if (requirePresence && useSponsor) {
            throw new Error(
              'Turn off sponsored fees to require a presence code.',
            );
          }
          if (requirePresence && missingUsdc > 0n) {
            throw new Error(
              'A presence code needs enough USDC; an XLM swap cannot carry one.',
            );
          }

          // A presence secret is generated here and only its hash is signed.
          // The secret is stored locally for the patient's pass.
          const secretForVoucher = requirePresence
            ? generatePresenceSecret()
            : null;
          const presence = secretForVoucher
            ? {
                secret: secretForVoucher,
                commitment: await presenceCommitment(secretForVoucher),
              }
            : null;
          const res =
            presence && requirePresence
              ? await voucher.createWithOptions(
                  { ...request },
                  { presenceCommitment: presence.commitment },
                  wrappedSign,
                )
              : missingUsdc > 0n
                ? await voucher.createWithXlmSwap(
                    { ...request, swapAmount: missingUsdc },
                    wrappedSign,
                    100,
                  )
                : await voucher.create(request, wrappedSign, useSponsor);
          setTransactionStatus('confirming');
          const balance = await usdc.balance(wallet).catch(() => null);
          if (balance !== null) setWalletBalance(balance);

          let newId: string | null = null;
          if (
            typeof res.returnValue === 'bigint' ||
            typeof res.returnValue === 'number'
          ) {
            newId = String(res.returnValue);
            if (presence) savePresenceSecret(newId, presence.secret);
            succeeded.push(newId);
            successfulTxs.push({ hash: res.hash, id: newId });
            void invalidateVouchers(newId);
          } else {
            successfulTxs.push({ hash: res.hash, id: null });
            void invalidateVouchers();
          }
          trackEvent('voucher_funded');
        } catch (err) {
          let failure = err;
          // A timed-out transaction may still land on chain. If it has not,
          // offer to resubmit with a higher fee using the same sequence
          // number — only one transaction per sequence number can be
          // included, so the first attempt cannot also succeed (#316).
          // The retry is a plain create paid by this wallet, so it is skipped
          // where that would drop the presence code the funder asked for or
          // charge XLM for fees they asked a sponsor to cover.
          if (
            err instanceof TransactionTimeoutError &&
            !requirePresence &&
            !useSponsor
          ) {
            const retryFee = BigInt(Number(BASE_FEE) * RETRY_FEE_MULTIPLIER);
            try {
              const retry = await voucher.create(
                { ...request },
                wrappedSign,
                false,
                retryFee,
              );
              const balance = await usdc.balance(wallet).catch(() => null);
              if (balance !== null) setWalletBalance(balance);
              let newId: string | null = null;
              if (
                typeof retry.returnValue === 'bigint' ||
                typeof retry.returnValue === 'number'
              ) {
                newId = String(retry.returnValue);
                succeeded.push(newId);
                successfulTxs.push({ hash: retry.hash, id: newId });
                void invalidateVouchers(newId);
              } else {
                successfulTxs.push({ hash: retry.hash, id: null });
                void invalidateVouchers();
              }
              trackEvent('voucher_funded');
              continue;
            } catch (retryErr) {
              failure = retryErr;
            }
          }

          const message = humaniseError(failure, VOUCHER_ERRORS);
          failed.push({
            label: service.label,
            error: message,
          });
          setBatchProgress(null);
          setBatchSummary({ succeeded, failed });
          toast.error(
            `Funded ${succeeded.length} of ${requests.length} service${requests.length === 1 ? '' : 's'} before ${service.label} failed: ${message}`,
          );
          return;
        }
      }

      setReviewing(false);
      setBatchProgress(null);
      setBatchSummary({ succeeded, failed });
      if (succeeded.length > 0) {
        clearCheckoutDraft(address);
        setDraftDismissed(true);
      }
      const firstId = succeeded[0];
      const lastHash = successfulTxs.at(-1)?.hash ?? null;
      toast.success(
        <>
          {requests.length === 1
            ? 'Voucher funded.'
            : `${succeeded.length} vouchers funded.`}
          {firstId && (
            <>
              {' '}
              <DetailLink
                detail={{ kind: 'voucher', id: firstId }}
                className="underline underline-offset-2"
              >
                Open voucher #{firstId}
              </DetailLink>{' '}
              ·{' '}
            </>
          )}
          {lastHash && (
            <ExplorerLink href={explorerTx(lastHash)}>
              View transaction
            </ExplorerLink>
          )}
        </>,
      );
    } catch (err) {
      const message = humaniseError(err, VOUCHER_ERRORS);
      setBatchProgress(null);
      setBatchSummary({
        succeeded,
        failed: [{ label: 'Funding', error: message }],
      });
      toast.error(message);
    } finally {
      setBusy(false);
      setTransactionStatus('idle');
    }
  }

  // An unknown clinic is a missing page, not an API failure.
  if (loadRawError instanceof ApiError && loadRawError.status === 404)
    notFound();
  if (loadError) return <Alert>{loadError}</Alert>;
  if (!provider) {
    return <SkeletonDetail />;
  }

  const status = STATUS_BADGES[provider.status] ?? UNKNOWN_STATUS;
  // Shown only for a clinic that published a location (#303). Both links are
  // inert until tapped, so opening this page contacts no maps provider.
  const directions = clinicDirectionsLinks(provider);
  const registeredAt = Number.isFinite(
    new Date(provider.registeredAt).getTime(),
  )
    ? String(provider.registeredAt)
    : null;
  const showSettled = !loadingSettled && !settledError;
  const websiteUrl = clinicMetadataUrl(provider.metadata?.website);
  const contactUrl = clinicMetadataUrl(provider.metadata?.contact);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="lg:col-span-full">
        <Breadcrumbs items={[{ label: provider.name }]} />
      </div>
      <div className="space-y-4">
        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-tight">
                {provider.name}
              </h1>
              <p className="mono mt-1 text-xs text-[var(--color-ink-soft)]">
                {provider.country} ·{' '}
                <CopyValue
                  value={provider.address}
                  chars={8}
                  label={t('components.copyValue.labels.clinicAddress')}
                />
              </p>
              {directions && (
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <a
                    href={directions.geo}
                    className="font-medium text-[var(--color-brand)] hover:underline"
                  >
                    {t('clinic.openInMaps')}
                  </a>
                  <a
                    href={directions.web}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[var(--color-ink-soft)] hover:underline"
                  >
                    {t('clinic.openInOpenStreetMap')}
                  </a>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <FavouriteButton
                address={provider.address}
                clinicName={provider.name}
              />
              <span
                className={`inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${status.className}`}
                aria-label={`Provider verification status: ${status.label}`}
              >
                {status.label}
              </span>
            </div>
          </div>

          {(registeredAt || showSettled || capacity !== undefined) && (
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-[var(--color-line)] pt-4 sm:grid-cols-3">
              {registeredAt && (
                <div>
                  <dt className="text-xs tracking-wide text-[var(--color-ink-soft)] uppercase">
                    Registered
                  </dt>
                  <dd className="mt-0.5 text-sm">{formatDate(registeredAt)}</dd>
                </div>
              )}
              {showSettled && (
                <div>
                  <dt className="text-xs tracking-wide text-[var(--color-ink-soft)] uppercase">
                    Vouchers settled
                  </dt>
                  <dd className="mt-0.5 text-sm tabular-nums">
                    {settledCount}
                  </dd>
                </div>
              )}
              {capacity !== undefined && (
                <div>
                  <dt className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
                    {t('clinic.capacity')}
                  </dt>
                  <dd
                    className={`mt-0.5 text-sm font-medium ${
                      clinicFull
                        ? 'text-[var(--color-danger)]'
                        : 'text-[var(--color-brand)]'
                    }`}
                  >
                    {clinicFull
                      ? t('clinic.capacityFull')
                      : capacity === 0
                        ? t('clinic.capacityUnlimitedShort', {
                            open: openVouchers ?? 0,
                          })
                        : t('clinic.capacityOutstanding', {
                            open: openVouchers ?? 0,
                            max: capacity,
                          })}
                  </dd>
                </div>
              )}
              {providerStats && (
                <div>
                  <dt className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
                    Value of settled care
                  </dt>
                  <dd className="mt-0.5 text-sm tabular-nums">
                    ${formatUsdc(providerStats.settledValue)}
                  </dd>
                </div>
              )}
            </dl>
          )}

          {(websiteUrl || contactUrl) && (
            <div className="mt-4 grid gap-2 border-t border-[var(--color-line)] pt-4 sm:grid-cols-2">
              <ClinicMetadataLink
                label={t('clinic.website')}
                destination={websiteUrl}
              />
              <ClinicMetadataLink
                label={t('clinic.contact')}
                destination={contactUrl}
              />
            </div>
          )}
        </Card>

        <Card className="divide-y divide-[var(--color-line)]">
          {provider.services
            .filter((s) => s.active !== false)
            .map((s) => {
              const checked = selectedCodes.includes(s.code);
              const upcoming = upcomingPrices?.[s.code];
              return (
                <button
                  key={s.code}
                  onClick={() => toggleService(s)}
                  className={`flex w-full items-center justify-between px-5 py-4 text-start transition hover:bg-[var(--color-canvas)] ${
                    checked ? 'bg-[var(--color-brand-soft)]/40' : ''
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded border text-[10px] font-bold ${
                        checked
                          ? 'border-[var(--color-brand)] bg-[var(--color-brand)] text-[var(--color-brand-text)]'
                          : 'border-[var(--color-line)] bg-[var(--color-surface)] text-transparent'
                      }`}
                    >
                      ✓
                    </span>
                    <div>
                      <div className="text-sm font-medium">{s.label}</div>
                      <div className="text-xs text-[var(--color-ink-soft)]">
                        Service code {s.code}
                      </div>
                    </div>
                  </div>
                  <div className="text-end">
                    <div className="mono text-sm">${formatUsdc(s.price)}</div>
                    <LocalEstimate amount={s.price} />
                    {upcoming && (
                      <div className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
                        {t('clinic.priceScheduled', {
                          price: `$${formatUsdc(upcoming.price, locale)}`,
                          date: formatDate(
                            new Date(upcoming.effectiveAt * 1000),
                            locale,
                          ),
                        })}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          {provider.services.length === 0 && (
            <p className="px-5 py-6 text-sm text-[var(--color-ink-soft)]">
              This clinic has not listed any services yet.
            </p>
          )}
        </Card>

        <section aria-labelledby="clinic-reviews-title">
          <Card className="space-y-2 p-5">
            <h2 id="clinic-reviews-title" className="font-medium">
              Patient ratings and reviews
            </h2>
            <p className="text-sm text-[var(--color-ink-soft)]">
              Ratings and written reviews are not published by the current
              healthcare API, so no patient feedback is shown here.
            </p>
          </Card>
        </section>
      </div>

      <Card className="h-fit space-y-4 p-5">
        <h2 className="font-medium">Fund care</h2>

        {clinicFull && (
          <Alert kind="info">{t('clinic.capacityFullFunders')}</Alert>
        )}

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
                  .join(', ')}
                .
              </Alert>
            )}
          </div>
        )}

        {isDraftVisible && existingDraftOnMount && (
          <div
            data-testid="checkout-draft-banner"
            className="rounded-lg border border-[var(--color-brand)]/30 bg-[var(--color-brand-soft)]/20 p-3 text-sm space-y-2"
          >
            <div className="font-medium text-xs text-[var(--color-ink)]">
              {t('checkoutDraft.foundTitle')}
            </div>
            <p className="text-xs text-[var(--color-ink-soft)]">
              {t('checkoutDraft.foundDescription', {
                count: existingDraftOnMount.selectedCodes.length,
              })}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <Button onClick={restoreDraft}>
                {t('checkoutDraft.restore')}
              </Button>
              <Button variant="ghost" onClick={discardDraft}>
                {t('checkoutDraft.discard')}
              </Button>
            </div>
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
                  <div
                    key={service.code}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="text-sm">{service.label}</span>
                    <span className="flex flex-col items-end">
                      <span className="mono text-sm">
                        ${formatUsdc(service.price)}
                      </span>
                      <LocalEstimate amount={service.price} />
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-3 border-t border-[var(--color-line)] pt-2 text-sm font-medium">
                  <span>Total</span>
                  <span className="flex flex-col items-end">
                    <span className="mono">${formatUsdc(selectionTotal)}</span>
                    <LocalEstimate amount={selectionTotal} />
                  </span>
                </div>
              </div>
            </Field>

            <SavedPatientControls
              identifier={identifier}
              keyValue={secret}
              onSelect={(patient) => {
                setIdentifier(patient?.identifier ?? '');
                setSecret(patient?.key ?? '');
                setGeneratedKey(false);
              }}
            />

            {/* #285: a secret generated here, committed on chain, carried by
                the patient. Nothing about it goes to the API. */}
            <label className="flex items-start gap-2 rounded-lg border border-[var(--color-line)] bg-[var(--color-canvas)] p-3">
              <input
                type="checkbox"
                checked={requirePresence}
                onChange={(e) => setRequirePresence(e.target.checked)}
                className="mt-0.5"
              />
              <span className="text-sm">
                {t('clinic.requirePresence')}
                <span className="mt-0.5 block text-xs text-[var(--color-ink-soft)]">
                  {t('clinic.requirePresenceNote')}
                </span>
              </span>
            </label>

            <label className="block">
              <span className="text-xs tracking-wide text-[var(--color-ink-soft)] uppercase">
                Patient reference
              </span>
              <input
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="e.g. clinic card number"
                className="mt-1 w-full rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
              />
            </label>

            <SecretKeyInput
              label="Secret key (32+ characters)"
              value={secret}
              onChange={(value) => {
                setSecret(value);
                setGeneratedKey(false);
              }}
              placeholder="stays on this device"
              action={
                <Button
                  variant="ghost"
                  onClick={() => {
                    setSecret(generateKey());
                    setGeneratedKey(true);
                  }}
                >
                  Generate
                </Button>
              }
            />
            <div>
              <span className="mt-1 block text-xs text-[var(--color-ink-soft)]">
                Used to derive an opaque reference. Never sent anywhere, and
                never written to the ledger.
              </span>
            </div>

            {generatedKey && (
              <Alert kind="info">
                This key is the only way to look up this patient&apos;s care
                history later. Save the patient on this browser or keep a
                separate backup; the key cannot be recovered.
              </Alert>
            )}

            <label className="block">
              <span className="text-xs tracking-wide text-[var(--color-ink-soft)] uppercase">
                Amount (USDC)
              </span>
              <input
                value={amount}
                onChange={(e) => setAmountOverride(e.target.value)}
                inputMode="decimal"
                readOnly={selectedServices.length > 1}
                aria-invalid={Boolean(amountError)}
                aria-describedby={
                  amountError ? 'clinic-amount-error' : undefined
                }
                className={`mono mt-1 w-full rounded-lg border px-3 py-2 text-sm ${amountError ? 'border-red-500' : 'border-[var(--color-line)]'}`}
              />
              {amountError ? (
                <span
                  id="clinic-amount-error"
                  className="mt-1 block text-xs text-red-600"
                >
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
                  {wallet
                    ? walletBalance === null
                      ? '—'
                      : `$${formatUsdc(walletBalance)}`
                    : 'Connect wallet'}
                </span>
                {usdcShortfall !== null && (
                  <span className="font-medium text-red-600">
                    Need ${formatUsdc(usdcShortfall)} more
                  </span>
                )}
              </div>
              {/* The quote arrives a moment after the form. Its two lines are
                  kept free so the fund button does not move under a click. */}
              <span className="mt-1 block min-h-8 text-xs text-[var(--color-ink-soft)]">
                {currentQuote && (
                  <>
                    Clinic receives ${formatUsdc(currentQuote.net)} after a $
                    {formatUsdc(currentQuote.fee)} protocol fee. Refunds are
                    free.
                  </>
                )}
              </span>
              <span
                role="status"
                className="mt-1 block text-xs text-[var(--color-ink-soft)]"
              >
                Estimated network fee: {networkFeeText}
              </span>
              {xlmSwapQuote && (
                <span className="mt-2 block rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  XLM swap: {formatXlm(xlmSwapQuote.xlmCost)} XLM quoted to buy{' '}
                  {formatUsdc(xlmSwapQuote.usdcAmount)} USDC, with a 1% slippage
                  cap of {formatXlm(xlmSwapQuote.maxXlm)} XLM before the
                  transaction aborts.
                </span>
              )}
              {!xlmSwapQuote && insufficientUsdcBalance && (
                <span className="mt-2 block text-xs text-red-600">
                  Not enough USDC in your wallet for this. You need $
                  {formatUsdc(usdcShortfall ?? 0n)} more.
                </span>
              )}
            </label>

            <label className="block">
              <span className="text-xs tracking-wide text-[var(--color-ink-soft)] uppercase">
                Patient must attend within
              </span>
              <select
                value={expiryChoice}
                onChange={(e) =>
                  setExpiryChoice(e.target.value as ExpiryChoice)
                }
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
                  <span className="text-xs tracking-wide text-[var(--color-ink-soft)] uppercase">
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

            {/* The faucet card's own trustline instructions would talk over
                the one-click prompt below, so it stays out of the way here. */}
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
                  Testnet only: one voucher up to 100 USDC, with fees up to 1
                  XLM. You still need an active account and enough USDC. The
                  sponsor checks eligibility. If declined, you can turn this off
                  to pay fees with XLM.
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
                  clinicFull ||
                  trustline.status === 'checking' ||
                  (insufficientUsdcBalance && !xlmSwapQuote)
                }
                className="w-full"
              >
                {busy
                  ? txStatus === 'signing'
                    ? t('common.signing')
                    : txStatus === 'submitting'
                      ? t('common.submitting')
                      : t('common.confirming')
                  : wallet
                    ? xlmSwapQuote && selectedServices.length === 1
                      ? 'Swap XLM & fund voucher'
                      : `Fund ${selectedServices.length === 1 ? 'voucher' : `${selectedServices.length} vouchers`}`
                    : 'Connect wallet'}
              </Button>
            )}

            {selected &&
              baseAmount !== null &&
              !useSponsor &&
              !requirePresence && (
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
                        <ExplorerLink href={explorerTx(hash)}>
                          View transaction
                        </ExplorerLink>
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
                label={t('components.copyValue.labels.contractId')}
              />{' '}
              and released to the clinic only after an attester confirms
              delivery. Unclaimed vouchers are refundable after {expirySummary}.
            </p>
          </>
        )}

        {selectedServices.length > 0 && reviewing && (
          <div className="space-y-4">
            <div>
              <h3 className="text-lg font-medium">Review funding</h3>
              <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
                Check the details below before signing{' '}
                {selectedServices.length === 1
                  ? 'the voucher'
                  : `${selectedServices.length} vouchers`}
                .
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
                    .map(
                      (service) =>
                        `${service.label} · $${formatUsdc(service.price)}`,
                    )
                    .join(', ')}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-[var(--color-ink-soft)]">
                  Patient reference
                </dt>
                <dd className="text-end font-medium">
                  {identifier || 'Not set'}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-[var(--color-ink-soft)]">Patient key</dt>
                <dd className="mono text-end font-medium">{maskedSecret}</dd>
              </div>
              {requirePresence && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-[var(--color-ink-soft)]">
                    {t('clinic.requirePresence')}
                  </dt>
                  <dd className="text-end font-medium text-[var(--color-brand)]">
                    {t('clinic.requirePresenceReview')}
                  </dd>
                </div>
              )}
              <div className="flex items-start justify-between gap-3">
                <dt className="text-[var(--color-ink-soft)]">Amount</dt>
                <dd className="text-end font-medium">
                  <span className="mono">${reviewAmount}</span>
                  {baseAmount !== null && (
                    <LocalEstimate amount={baseAmount} className="block" />
                  )}
                </dd>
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
                    up to {formatXlm(xlmSwapQuote.maxXlm)} XLM for{' '}
                    {formatUsdc(xlmSwapQuote.usdcAmount)} USDC
                  </dd>
                </div>
              )}
              <div className="flex items-start justify-between gap-3">
                <dt className="text-[var(--color-ink-soft)]">Expires</dt>
                <dd className="text-end font-medium">{expirySummary}</dd>
              </div>
            </dl>

            {/* Decoded Transaction Details (#334) */}
            {decodeKey !== null && (
              <details
                className="group rounded-xl border border-[var(--color-line)] bg-[var(--color-canvas)] p-4 text-xs"
                data-testid="decoded-transaction-details"
                onToggle={(event) => setDetailsOpen(event.currentTarget.open)}
              >
                <summary className="flex cursor-pointer items-center justify-between font-medium text-[var(--color-ink)]">
                  <span>Transaction details (decoded contract call)</span>
                  <span className="text-xs text-[var(--color-ink-soft)] group-open:hidden">
                    + Show
                  </span>
                  <span className="hidden text-xs text-[var(--color-ink-soft)] group-open:inline">
                    − Hide
                  </span>
                </summary>
                <div className="mt-3 space-y-2 border-t border-[var(--color-line)] pt-3 font-mono text-[11px] break-all text-[var(--color-ink-soft)]">
                  {currentDecoded === null ? (
                    <div>Decoding transaction envelope from Soroban…</div>
                  ) : decodedCall === null ? (
                    <div>
                      These details could not be loaded. Check the transaction
                      in your wallet before you sign.
                    </div>
                  ) : (
                    <>
                      <div>
                        <span className="font-semibold text-[var(--color-ink)]">
                          Contract:
                        </span>{' '}
                        {decodedCall.contractId}
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--color-ink)]">
                          Function:
                        </span>{' '}
                        {decodedCall.method}
                      </div>
                      <div className="space-y-1">
                        <div className="font-semibold text-[var(--color-ink)]">
                          Decoded Arguments:
                        </div>
                        {decodedCall.args?.map((arg) => (
                          <div
                            key={arg.name}
                            className="flex flex-col ps-2 sm:flex-row sm:gap-2"
                          >
                            <span className="text-[var(--color-ink)]">
                              {arg.name}:
                            </span>
                            <span>{arg.value}</span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </details>
            )}

            {useSponsor && (
              <Alert kind="info">
                Requesting sponsored transaction fees. Your signed funding
                transaction is sent to the sponsor; your patient identifier and
                secret key stay here. A declined request will not fall back to
                charging your XLM.
              </Alert>
            )}

            <div className="flex gap-2">
              <Button
                variant="ghost"
                className="flex-1"
                onClick={() => setReviewing(false)}
              >
                Back
              </Button>
              <Button
                className="flex-1"
                onClick={() => void fund()}
                disabled={
                  busy ||
                  clinicFull ||
                  (insufficientUsdcBalance && !xlmSwapQuote)
                }
              >
                {busy
                  ? txStatus === 'signing'
                    ? t('common.signing')
                    : txStatus === 'submitting'
                      ? t('common.submitting')
                      : t('common.confirming')
                  : 'Confirm'}
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
