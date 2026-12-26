'use client';

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import { Alert, Card, ExplorerLink } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { VerifyPatient } from '@/components/VerifyPatient';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { formatDate, formatUsdc } from '@/lib/amounts';
import { trackEvent } from '@/lib/analytics';
import { api, ApiError, type Voucher } from '@/lib/api';
import {
  CHECK_IN_STEPS,
  checkInProblem,
  checkInStepNumber,
  parseCheckInCode,
  type CheckInProblem,
  type CheckInStep,
} from '@/lib/check-in';
import { explorerTx } from '@/lib/config';
import { humaniseError, VOUCHER_ERRORS } from '@/lib/errors';
import { invalidateVouchers } from '@/lib/hooks';
import { setTransactionStatus, useTransactionStatus } from '@/lib/pending-tx';
import { voucher as protocol } from '@/lib/protocol';
import { EXPECTED_STATUS, pollVoucherStatus } from '@/lib/reconcile';
import type { SignFn } from '@/lib/stellar';
import { useWallet } from '@/lib/wallet';

const PROBLEM_KEYS: Record<CheckInProblem, string> = {
  'wrong-clinic': 'wrongClinic',
  'already-claimed': 'alreadyClaimed',
  'not-claimable': 'notClaimable',
  expired: 'expired',
};

/** Keys typed into these belong to the control, not to the shortcut. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)
  );
}

/**
 * Keyboard-first check-in at the clinic desk (#505).
 *
 * Three steps, each with focus already where the next key press belongs, so a
 * front-desk clerk never needs a pointer:
 *
 * 1. **Find the voucher** — type the number on the pass, or let a USB or
 *    Bluetooth barcode scanner type the QR for you; Enter looks it up. A
 *    voucher for another clinic, already claimed, expired or otherwise not
 *    claimable is stopped here with the reason, before any wallet prompt.
 * 2. **Confirm the patient** — focus lands in the patient-reference field of
 *    the existing point-of-care check (#33); Enter checks. Nothing typed
 *    there is stored or sent, and only the match result leaves it.
 * 3. **Claim** — after a match, focus lands on the claim button; Enter
 *    claims. On success the desk returns to step 1 for the next patient.
 *
 * `c` (outside a text field) jumps to the current step, and Esc anywhere in
 * the panel starts over. The claim path is the same as `VoucherRow`'s:
 * signed in the wallet, queued when offline (#301), then reconciled with
 * the indexer (#9).
 */
export function ClinicCheckIn({ onDone }: { onDone?: () => void }) {
  const { address, signTransaction, connect } = useWallet();
  const { t, locale } = useLocaleContext();
  const toast = useToast();
  const txStatus = useTransactionStatus();

  const headingId = useId();
  const codeId = useId();
  const codeHelpId = useId();

  const [step, setStep] = useState<CheckInStep>('code');
  const [code, setCode] = useState('');
  const [voucher, setVoucher] = useState<Voucher | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [presenceRequired, setPresenceRequired] = useState(false);
  const [presenceCode, setPresenceCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lastCheckedIn, setLastCheckedIn] = useState<string | null>(null);

  const sectionRef = useRef<HTMLElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const patientRef = useRef<HTMLDivElement>(null);
  const claimRef = useRef<HTMLButtonElement>(null);
  // Focus moves only as the result of a key press or click here, never on
  // the first render: landing on the clinic desk must not steal focus.
  const moveFocus = useRef(false);
  // After a failed claim, put focus back on the button once it is enabled
  // again (a disabled button cannot take focus), so Enter retries.
  const refocusClaim = useRef(false);
  // A lookup answered after "start over" must not resurrect the old voucher.
  const lookup = useRef(0);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  // Reads only refs, so it is stable and safe to call from any effect.
  const focusStep = useCallback((current: CheckInStep) => {
    if (current === 'code') codeRef.current?.focus();
    else if (current === 'patient') patientRef.current?.querySelector('input')?.focus();
    else claimRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    focusStep(step);
  }, [step, focusStep]);

  useEffect(() => {
    if (claiming || !refocusClaim.current) return;
    refocusClaim.current = false;
    claimRef.current?.focus();
  }, [claiming]);

  function go(next: CheckInStep) {
    moveFocus.current = true;
    setStep(next);
    // Re-entering the same step (start over from step 1) still refocuses.
    if (next === step) focusStep(next);
  }

  function startOver() {
    if (claiming) return;
    lookup.current += 1;
    setLookingUp(false);
    setVoucher(null);
    setCode('');
    setError(null);
    go('code');
  }

  // `c` from anywhere on the desk (outside a text field or dialog) jumps to
  // the check-in, at whichever step it is on.
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key !== 'c' || isTypingTarget(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      focusStep(step);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [step, focusStep]);

  // Esc anywhere inside the panel starts over. A native listener rather
  // than an `onKeyDown` prop: the panel is a region, not a control, and it
  // only listens for keys its own fields and buttons already receive.
  // Re-registered each render so it always sees the current step.
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || claiming) return;
      if (step === 'code' && !code && !error) return;
      e.preventDefault();
      startOver();
    };
    section.addEventListener('keydown', onKeyDown);
    return () => section.removeEventListener('keydown', onKeyDown);
  });

  async function lookUp(e: FormEvent) {
    e.preventDefault();
    if (lookingUp || !address) return;
    const parsed = parseCheckInCode(code);
    if (!parsed) {
      setError(t('checkIn.invalidCode'));
      return;
    }
    const request = ++lookup.current;
    setLookingUp(true);
    setError(null);
    try {
      const found = await api.voucher(parsed.voucherId);
      if (!mounted.current || request !== lookup.current) return;
      const problem = checkInProblem(found, address, Date.now());
      if (problem) {
        setError(
          t(`checkIn.problems.${PROBLEM_KEYS[problem]}`, {
            id: found.id,
            status: t(`voucherCopy.statuses.${found.status}`),
          }),
        );
        return;
      }
      // A presence code on the pass (#285) is read only to find the voucher:
      // like the camera scanner, the desk never stores it or puts it in a URL.
      const options =
        typeof protocol.options === 'function'
          ? await protocol.options(found.id).catch(() => null)
          : null;
      setPresenceRequired(Boolean(options?.presenceCommitment));
      setPresenceCode('');
      setVoucher(found);
      setCode('');
      go('patient');
    } catch (err) {
      if (!mounted.current || request !== lookup.current) return;
      setError(
        err instanceof ApiError && err.status === 404
          ? t('checkIn.notFound', { id: parsed.voucherId })
          : humaniseError(err, undefined, locale),
      );
    } finally {
      if (mounted.current && request === lookup.current) setLookingUp(false);
    }
  }

  function finished(id: string) {
    setLastCheckedIn(id);
    setVoucher(null);
    go('code');
    onDone?.();
  }

  async function claim() {
    if (!voucher || claiming) return;
    if (!address) return void connect();
    const id = voucher.id;
    setClaiming(true);
    setError(null);
    setTransactionStatus('signing');
    try {
      const sign: SignFn = async (...args) => {
        setTransactionStatus('signing');
        const signed = await signTransaction(...args);
        setTransactionStatus('submitting');
        return signed;
      };
      const res = presenceRequired
        ? await protocol.claimWithProof(address, id, presenceCode, sign)
        : await protocol.claim(address, id, sign);
      setTransactionStatus('confirming');
      if ('queued' in res && res.queued) {
        // Signed and kept for when the connection returns (#301); the desk's
        // offline queue reports it from here.
        toast.success(t('checkIn.queued', { id }));
        if (mounted.current) finished(id);
        return;
      }
      trackEvent('voucher_claimed');
      const outcome = await pollVoucherStatus(
        () => api.voucher(id).then((detail) => detail.status),
        EXPECTED_STATUS.claim,
      );
      void invalidateVouchers(id);
      toast.success(
        <>
          {t('checkIn.claimed', { id })}{' '}
          {outcome !== 'matched' && `${t('common.indexerCatchUp')} `}
          <ExplorerLink href={explorerTx(res.hash)}>{t('common.viewTransaction')}</ExplorerLink>
        </>,
      );
      if (mounted.current) finished(id);
    } catch (err) {
      if (!mounted.current) return;
      setError(humaniseError(err, VOUCHER_ERRORS, locale));
      // Stay on the claim step; focus returns once the button re-enables.
      refocusClaim.current = true;
    } finally {
      setTransactionStatus('idle');
      if (mounted.current) setClaiming(false);
    }
  }

  const stepNumber = checkInStepNumber(step);
  const claimLabel = claiming
    ? txStatus === 'signing'
      ? t('common.signing')
      : txStatus === 'submitting'
        ? t('common.submitting')
        : t('common.confirming')
    : t('checkIn.claim', { id: voucher?.id ?? '' });

  return (
    <section ref={sectionRef} aria-labelledby={headingId}>
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id={headingId} className="text-lg font-semibold">
              {t('checkIn.title')}
            </h2>
            <p className="mt-1 text-sm text-[var(--color-ink-soft)]">{t('checkIn.intro')}</p>
          </div>
          <p className="text-xs text-[var(--color-ink-soft)]">
            <kbd className="mono rounded border border-[var(--color-line)] px-1">c</kbd>{' '}
            {t('checkIn.keyStart')} ·{' '}
            <kbd className="mono rounded border border-[var(--color-line)] px-1">Enter</kbd>{' '}
            {t('checkIn.keyContinue')} ·{' '}
            <kbd className="mono rounded border border-[var(--color-line)] px-1">Esc</kbd>{' '}
            {t('checkIn.keyReset')}
          </p>
        </div>

        <ol className="flex flex-wrap gap-2 text-xs">
          {CHECK_IN_STEPS.map((s, index) => (
            <li
              key={s}
              aria-current={s === step ? 'step' : undefined}
              className={`rounded-full px-2.5 py-1 font-medium ring-1 ring-inset ${
                s === step
                  ? 'bg-[var(--color-brand)] text-[var(--color-brand-text)] ring-transparent'
                  : index < stepNumber - 1
                    ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                    : 'text-[var(--color-ink-soft)] ring-[var(--color-line)]'
              }`}
            >
              {index + 1}. {t(`checkIn.steps.${s}`)}
            </li>
          ))}
        </ol>

        {/* One polite announcement per step, so a screen reader hears where
            the flow is without the panel being re-read. */}
        <p role="status" aria-live="polite" className="sr-only">
          {t('checkIn.stepStatus', {
            step: stepNumber,
            total: CHECK_IN_STEPS.length,
            label: t(`checkIn.steps.${step}`),
          })}
        </p>

        {step === 'code' && (
          <form onSubmit={(e) => void lookUp(e)} className="flex flex-wrap items-end gap-2">
            <label htmlFor={codeId} className="block min-w-0 flex-1 sm:max-w-sm">
              <span className="text-xs tracking-wide text-[var(--color-ink-soft)] uppercase">
                {t('checkIn.codeLabel')}
              </span>
              <input
                id={codeId}
                ref={codeRef}
                type="text"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  setError(null);
                }}
                aria-keyshortcuts="c"
                aria-describedby={codeHelpId}
                aria-invalid={error ? true : undefined}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="search"
                placeholder={t('checkIn.codePlaceholder')}
                className="mono mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
              />
            </label>
            <button
              type="submit"
              disabled={lookingUp || !code.trim()}
              className="inline-flex max-sm:min-h-11 items-center justify-center rounded-lg bg-[var(--color-brand)] px-4 py-2 text-sm font-medium text-[var(--color-brand-text)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {lookingUp ? t('checkIn.lookingUp') : t('checkIn.lookUp')}
            </button>
            <p id={codeHelpId} className="w-full text-xs text-[var(--color-ink-soft)]">
              {t('checkIn.codeHelp')}
            </p>
          </form>
        )}

        {voucher && step !== 'code' && (
          <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-canvas)] p-3 text-sm">
            <div className="font-medium">
              {t('checkIn.voucherSummary', {
                id: voucher.id,
                service: voucher.serviceLabel ?? t('voucherCopy.serviceCodeOnly', { code: voucher.serviceCode }),
                amount: formatUsdc(voucher.amount, locale),
              })}
            </div>
            <div className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
              {t('checkIn.expires', { date: formatDate(voucher.expiresAt, locale) })}
            </div>
          </div>
        )}

        {voucher && step === 'patient' && (
          <div ref={patientRef} className="space-y-2">
            <p className="text-sm">{t('checkIn.patientPrompt')}</p>
            <VerifyPatient
              key={voucher.id}
              expectedRef={voucher.beneficiaryRef}
              onVerifiedChange={(verified) => {
                if (verified) go('claim');
              }}
            />
          </div>
        )}

        {voucher && step === 'claim' && (
          <div className="space-y-2">
            <Alert kind="success">{t('checkIn.patientConfirmed')}</Alert>
            {presenceRequired && (
              <div className="space-y-2">
                <p className="text-sm">
                  Enter the code the patient brought before claiming.
                </p>
                <label className="block">
                  <span className="text-xs text-[var(--color-ink-soft)]">
                    Patient presence code
                  </span>
                  <input
                    aria-label="Patient presence code"
                    value={presenceCode}
                    onChange={(event) => setPresenceCode(event.target.value)}
                    className="mono mt-1 w-full rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
                  />
                </label>
              </div>
            )}
            <button
              ref={claimRef}
              type="button"
              onClick={() => void claim()}
              disabled={claiming || (presenceRequired && !presenceCode.trim())}
              className="inline-flex max-sm:min-h-11 items-center justify-center rounded-lg bg-[var(--color-brand)] px-4 py-2 text-sm font-medium text-[var(--color-brand-text)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {claimLabel}
            </button>
          </div>
        )}

        {error && <Alert>{error}</Alert>}

        {step !== 'code' && (
          <button
            type="button"
            onClick={startOver}
            disabled={claiming}
            className="text-xs font-medium text-[var(--color-ink-soft)] underline underline-offset-2 hover:text-[var(--color-ink)] disabled:opacity-40"
          >
            {t('checkIn.startOver')}
          </button>
        )}

        {step === 'code' && lastCheckedIn && !error && (
          <p className="text-xs text-[var(--color-ink-soft)]">
            {t('checkIn.lastCheckedIn', { id: lastCheckedIn })}
          </p>
        )}
      </Card>
    </section>
  );
}
