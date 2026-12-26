'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

import { SavedPatientControls } from '@/components/SavedPatientControls';
import { useToast } from '@/components/Toast';
import { Alert, Button, Card, Empty } from '@/components/ui';
import { formatDate, formatUsdc, shortAddress } from '@/lib/amounts';
import { trackEvent } from '@/lib/analytics';
import { beneficiaryRef, generateKey } from '@/lib/beneficiary';
import { humaniseError, VOUCHER_ERRORS } from '@/lib/errors';
import { invalidateVouchers, useProviders } from '@/lib/hooks';
import { voucher } from '@/lib/protocol';
import {
  createPlan,
  currentTimeMs,
  INTERVAL_PRESETS,
  isPlanDue,
  loadPlans,
  planStatusLabel,
  recordPlanRun,
  removePlan,
  toDateUtc,
  upsertPlan,
  validatePlanDraft,
  type PlanDraft,
  type PlanErrors,
  type RecurringPlan,
} from '@/lib/recurring';
import { useSavedIdentity } from '@/lib/useSavedIdentity';
import { useWallet } from '@/lib/wallet';

const DAY_SECONDS = 86_400;

function intervalLabel(days: number): string {
  const preset = INTERVAL_PRESETS.find((item) => item.days === days);
  return preset ? preset.label : `Every ${days} days`;
}

/**
 * Funder recurring funding setup (#561).
 *
 * A plan stores the clinic, services, per-voucher amount, repeat interval,
 * start date, optional stop conditions and the opaque patient reference on
 * this device. Funding is never automatic: when a run is due, the funder
 * reviews the plan and signs the funding transaction in their wallet, the
 * same non-custodial path as a one-off voucher.
 */
export function RecurringFunding() {
  const { providers } = useProviders({ status: 'Active' });
  const { address: wallet, signTransaction, connect } = useWallet();
  const saved = useSavedIdentity();
  const toast = useToast();

  const [identifierDraft, setIdentifier] = useState<string | null>(null);
  const [secretDraft, setSecret] = useState<string | null>(null);
  const identifier = identifierDraft ?? saved.identifier;
  const secret = secretDraft ?? saved.key;
  const [generatedKey, setGeneratedKey] = useState(false);

  const [plans, setPlans] = useState<RecurringPlan[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [providerAddress, setProviderAddress] = useState('');
  const [selectedCodes, setSelectedCodes] = useState<number[]>([]);
  const [amount, setAmount] = useState('10');
  const [intervalChoice, setIntervalChoice] = useState('30');
  const [customInterval, setCustomInterval] = useState('14');
  const [startDate, setStartDate] = useState(() => toDateUtc(currentTimeMs()));
  const [endDate, setEndDate] = useState('');
  const [maxRuns, setMaxRuns] = useState('');
  const [expiryDays, setExpiryDays] = useState('30');
  const [errors, setErrors] = useState<PlanErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);

  useEffect(() => {
    // Load local plans after mount so server and first client renders agree.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlans(loadPlans());
    setLoaded(true);
  }, []);

  const provider = useMemo(
    () => providers.find((item) => item.address === providerAddress) ?? null,
    [providerAddress, providers],
  );
  const services = provider?.services ?? [];

  function toggleService(code: number, checked: boolean) {
    setSelectedCodes((current) =>
      checked
        ? [...new Set([...current, code])]
        : current.filter((item) => item !== code),
    );
  }

  async function createRecurringPlan() {
    if (!provider) {
      setErrors({ clinicAddress: 'Choose a clinic.' });
      setFormError('Choose a clinic.');
      return;
    }
    const intervalDays =
      intervalChoice === 'custom' ? Number(customInterval) : Number(intervalChoice);
    const parsedMaxRuns = maxRuns.trim() === '' ? null : Number(maxRuns);
    const draft: PlanDraft = {
      clinicAddress: provider.address,
      clinicName: provider.name,
      serviceCodes: selectedCodes,
      serviceLabels: selectedCodes.map(
        (code) =>
          services.find((service) => service.code === code)?.label ??
          `Service ${code}`,
      ),
      amount,
      intervalDays,
      startDate,
      endDate: endDate.trim() || null,
      maxRuns: parsedMaxRuns,
      expiryDays: Number(expiryDays),
    };
    const nextErrors = validatePlanDraft(draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setFormError('Check the highlighted fields.');
      return;
    }
    if (!identifier.trim() || secret.length < 32) {
      setFormError(
        'Enter the patient reference and a secret key of at least 32 characters.',
      );
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const ref = await beneficiaryRef(identifier, secret);
      const plan = createPlan(draft, ref, { nowMs: currentTimeMs() });
      setPlans(upsertPlan(plan));
      setSelectedCodes([]);
      setAmount('10');
      setIntervalChoice('30');
      setCustomInterval('14');
      setEndDate('');
      setMaxRuns('');
      setErrors({});
      toast.success('Recurring funding plan created.');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not create the plan.';
      setFormError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  async function fundPlan(plan: RecurringPlan) {
    if (!wallet) {
      void connect();
      return;
    }
    if (plan.status !== 'active') return;
    setBusyPlanId(plan.id);
    setFormError(null);
    const voucherIds: string[] = [];
    const txHashes: string[] = [];
    try {
      const expiresAt =
        Math.floor(currentTimeMs() / 1000) + plan.expiryDays * DAY_SECONDS;
      for (const code of plan.serviceCodes) {
        const res = await voucher.create(
          {
            funder: wallet,
            beneficiaryRef: plan.beneficiaryRef,
            provider: plan.clinicAddress,
            serviceCode: code,
            amount: BigInt(plan.amountBaseUnits),
            expiresAt,
          },
          signTransaction,
        );
        txHashes.push(res.hash);
        if (
          typeof res.returnValue === 'bigint' ||
          typeof res.returnValue === 'number'
        ) {
          const id = String(res.returnValue);
          voucherIds.push(id);
          void invalidateVouchers(id);
        }
        trackEvent('voucher_funded');
      }
      const updated = recordPlanRun(plan, {
        voucherIds,
        txHashes,
        at: new Date(currentTimeMs()).toISOString(),
        nowMs: currentTimeMs(),
      });
      setPlans(upsertPlan(updated));
      toast.success(
        voucherIds.length > 0
          ? `Funded ${voucherIds.length} voucher${voucherIds.length === 1 ? '' : 's'} for ${plan.clinicName}.`
          : `Funded ${plan.clinicName}.`,
      );
    } catch (err) {
      const message = humaniseError(err, VOUCHER_ERRORS);
      if (voucherIds.length > 0) {
        const updated = recordPlanRun(plan, {
          voucherIds,
          txHashes,
          at: new Date(currentTimeMs()).toISOString(),
          nowMs: currentTimeMs(),
        });
        setPlans(upsertPlan(updated));
      }
      toast.error(message);
    } finally {
      setBusyPlanId(null);
    }
  }

  function setPlanStatus(plan: RecurringPlan, status: RecurringPlan['status']) {
    setPlans(upsertPlan({ ...plan, status }));
  }

  function deletePlan(plan: RecurringPlan) {
    setPlans(removePlan(plan.id));
    toast.success('Recurring plan removed.');
  }

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <Link
          href="/my"
          className="inline-flex items-center text-sm font-medium text-[var(--color-brand)] hover:underline"
        >
          ← My vouchers
        </Link>
        <h1 className="text-xl font-semibold tracking-tight">Recurring funding</h1>
        <p className="max-w-2xl text-sm text-[var(--color-ink-soft)]">
          Set up repeat voucher funding with a fixed amount, an interval and
          recipient criteria. Plans are stored on this device. Nothing is
          charged automatically: when a run is due, you sign the voucher in
          your wallet.
        </p>
      </div>

      <Card className="space-y-4 p-5">
        <h2 className="font-medium">New recurring plan</h2>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void createRecurringPlan();
          }}
        >
          <label className="block">
            <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
              Clinic (recipient criteria)
            </span>
            <select
              value={providerAddress}
              onChange={(event) => {
                setProviderAddress(event.target.value);
                setSelectedCodes([]);
              }}
              aria-invalid={Boolean(errors.clinicAddress)}
              aria-describedby={errors.clinicAddress ? 'plan-clinic-error' : undefined}
              className="mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
            >
              <option value="">Choose a clinic</option>
              {providers.map((item) => (
                <option key={item.address} value={item.address}>
                  {item.name}, {item.country}
                </option>
              ))}
            </select>
            {errors.clinicAddress && (
              <span id="plan-clinic-error" className="mt-1 block text-xs text-red-600">
                {errors.clinicAddress}
              </span>
            )}
          </label>

          <fieldset>
            <legend className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
              Services covered
            </legend>
            {provider && services.length === 0 && (
              <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
                This clinic has no listed services yet.
              </p>
            )}
            {!provider && (
              <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
                Choose a clinic to see its services.
              </p>
            )}
            {services.length > 0 && (
              <div className="mt-2 space-y-2">
                {services.map((service) => (
                  <label key={service.code} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selectedCodes.includes(service.code)}
                      onChange={(event) =>
                        toggleService(service.code, event.target.checked)
                      }
                    />
                    <span className="flex-1">{service.label}</span>
                    <span className="mono text-xs text-[var(--color-ink-soft)]">
                      ${formatUsdc(service.price)}
                    </span>
                  </label>
                ))}
              </div>
            )}
            {errors.serviceCodes && (
              <span className="mt-1 block text-xs text-red-600">
                {errors.serviceCodes}
              </span>
            )}
          </fieldset>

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
              onChange={(event) => setIdentifier(event.target.value)}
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
                onChange={(event) => {
                  setSecret(event.target.value);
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
              written to the ledger. The plan stores only that reference.
            </span>
          </label>

          {generatedKey && (
            <Alert kind="info">
              This key is the only way to look up this patient&apos;s care
              history later. Save the patient on this browser or keep a separate
              backup; the key cannot be recovered.
            </Alert>
          )}

          <label className="block">
            <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
              Amount per voucher (USDC)
            </span>
            <input
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="decimal"
              aria-invalid={Boolean(errors.amount)}
              aria-describedby={errors.amount ? 'plan-amount-error' : undefined}
              className={`mono mt-1 w-full rounded-lg border px-3 py-2 text-sm ${
                errors.amount ? 'border-red-500' : 'border-[var(--color-line)]'
              }`}
            />
            {errors.amount && (
              <span id="plan-amount-error" className="mt-1 block text-xs text-red-600">
                {errors.amount}
              </span>
            )}
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
                Repeat interval
              </span>
              <select
                value={intervalChoice}
                onChange={(event) => setIntervalChoice(event.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
              >
                {INTERVAL_PRESETS.map((preset) => (
                  <option key={preset.days} value={String(preset.days)}>
                    {preset.label}
                  </option>
                ))}
                <option value="custom">Custom interval</option>
              </select>
            </label>

            {intervalChoice === 'custom' && (
              <label className="block">
                <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
                  Custom interval (days)
                </span>
                <input
                  value={customInterval}
                  onChange={(event) => setCustomInterval(event.target.value)}
                  inputMode="numeric"
                  aria-invalid={Boolean(errors.intervalDays)}
                  className="mt-1 w-full rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
                />
                {errors.intervalDays && (
                  <span className="mt-1 block text-xs text-red-600">
                    {errors.intervalDays}
                  </span>
                )}
              </label>
            )}

            <label className="block">
              <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
                Start date
              </span>
              <input
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
                aria-invalid={Boolean(errors.startDate)}
                className="mt-1 w-full rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
              />
              {errors.startDate && (
                <span className="mt-1 block text-xs text-red-600">
                  {errors.startDate}
                </span>
              )}
            </label>

            <label className="block">
              <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
                End date (optional)
              </span>
              <input
                type="date"
                value={endDate}
                onChange={(event) => setEndDate(event.target.value)}
                min={startDate}
                aria-invalid={Boolean(errors.endDate)}
                className="mt-1 w-full rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
              />
              {errors.endDate && (
                <span className="mt-1 block text-xs text-red-600">
                  {errors.endDate}
                </span>
              )}
            </label>

            <label className="block">
              <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
                Stop after runs (optional)
              </span>
              <input
                value={maxRuns}
                onChange={(event) => setMaxRuns(event.target.value)}
                inputMode="numeric"
                placeholder="No limit"
                aria-invalid={Boolean(errors.maxRuns)}
                className="mt-1 w-full rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
              />
              {errors.maxRuns && (
                <span className="mt-1 block text-xs text-red-600">
                  {errors.maxRuns}
                </span>
              )}
            </label>

            <label className="block">
              <span className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
                Voucher validity (days)
              </span>
              <input
                value={expiryDays}
                onChange={(event) => setExpiryDays(event.target.value)}
                inputMode="numeric"
                aria-invalid={Boolean(errors.expiryDays)}
                className="mt-1 w-full rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
              />
              {errors.expiryDays && (
                <span className="mt-1 block text-xs text-red-600">
                  {errors.expiryDays}
                </span>
              )}
            </label>
          </div>

          {formError && <Alert>{formError}</Alert>}

          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Create recurring plan'}
          </Button>
        </form>
      </Card>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Your recurring plans</h2>
        {loaded && plans.length === 0 && (
          <Empty
            title="No recurring plans yet"
            description="Create a plan above to fund the same clinic and services on a schedule."
          />
        )}
        {plans.map((plan) => {
          const due = isPlanDue(plan, currentTimeMs());
          return (
            <article
              key={plan.id}
              role="region"
              aria-label={`Recurring plan for ${plan.clinicName}`}
              className="space-y-4 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-medium">{plan.clinicName}</h3>
                  <p className="mono text-xs text-[var(--color-ink-soft)]">
                    {shortAddress(plan.clinicAddress, 6)}
                  </p>
                </div>
                <span className="inline-flex rounded-full border border-[var(--color-line)] px-2.5 py-0.5 text-xs font-medium">
                  {planStatusLabel(plan)}
                </span>
              </div>

              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-[var(--color-ink-soft)]">
                    Amount per voucher
                  </dt>
                  <dd className="mono font-medium">
                    ${formatUsdc(plan.amountBaseUnits)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--color-ink-soft)]">Interval</dt>
                  <dd className="font-medium">{intervalLabel(plan.intervalDays)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--color-ink-soft)]">Services</dt>
                  <dd className="font-medium">
                    {plan.serviceLabels.length > 0
                      ? plan.serviceLabels.join(', ')
                      : plan.serviceCodes.join(', ')}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--color-ink-soft)]">
                    Patient reference
                  </dt>
                  <dd className="mono text-xs">{plan.beneficiaryRef.slice(0, 12)}…</dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--color-ink-soft)]">
                    {plan.status === 'completed' ? 'Completed' : 'Next run'}
                  </dt>
                  <dd className="font-medium">{formatDate(plan.nextRunAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--color-ink-soft)]">Runs funded</dt>
                  <dd className="font-medium">
                    {plan.runs.length}
                    {plan.maxRuns !== null ? ` of ${plan.maxRuns}` : ''}
                    {plan.lastRunAt ? ` · last ${formatDate(plan.lastRunAt)}` : ''}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap gap-2">
                {plan.status === 'active' && (
                  <Button
                    onClick={() => void fundPlan(plan)}
                    disabled={busyPlanId !== null}
                  >
                    {busyPlanId === plan.id
                      ? 'Funding…'
                      : wallet
                        ? due
                          ? 'Fund due now'
                          : 'Fund now'
                        : 'Connect wallet to fund'}
                  </Button>
                )}
                {plan.status !== 'completed' && (
                  <Button
                    variant="ghost"
                    disabled={busyPlanId !== null}
                    onClick={() =>
                      setPlanStatus(
                        plan,
                        plan.status === 'paused' ? 'active' : 'paused',
                      )
                    }
                  >
                    {plan.status === 'paused' ? 'Resume' : 'Pause'}
                  </Button>
                )}
                <Button
                  variant="danger"
                  disabled={busyPlanId !== null}
                  onClick={() => deletePlan(plan)}
                >
                  Delete
                </Button>
              </div>
            </article>
          );
        })}
      </section>

      <p className="text-xs text-[var(--color-ink-soft)]">
        Planning only. This app does not hold funds or start automatic payments;
        each voucher is created and signed by your wallet when you choose to
        fund it.
      </p>
    </div>
  );
}
