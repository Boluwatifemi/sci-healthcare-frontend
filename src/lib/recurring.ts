/**
 * Recurring voucher funding plans (#561).
 *
 * A plan is a local, non-custodial instruction: the funder chooses a clinic,
 * one or more services, a per-voucher amount, a repeat interval, a start date
 * and optional stop conditions. The app stores the plan in localStorage and
 * never moves money on its own: when a run is due, the funder signs the
 * voucher funding transaction from their wallet, exactly like a one-off
 * funding.
 *
 * The patient is represented only by the same opaque 32-byte reference used
 * on chain. The identifier and secret key are used at creation time to derive
 * that reference and are not stored in the plan.
 */

import { toBaseUnits } from './amounts';
import { getStorageItem, setStorageItem, STORAGE_KEYS } from './storage';

export const RECURRING_PLANS_KEY = STORAGE_KEYS.RECURRING_PLANS;

export const DAY_MS = 86_400_000;

/** Current time in milliseconds; kept in this module so UI code stays pure. */
export function currentTimeMs(): number {
  return Date.now();
}

/** Common repeat intervals. A custom interval is any whole number of days. */
export const INTERVAL_PRESETS = [
  { days: 7, label: 'Every week' },
  { days: 14, label: 'Every 2 weeks' },
  { days: 30, label: 'Every month' },
  { days: 90, label: 'Every 3 months' },
] as const;

export type PlanStatus = 'active' | 'paused' | 'completed';

export type PlanRun = {
  /** When the run was funded (ISO timestamp). */
  at: string;
  voucherIds: string[];
  txHashes: string[];
};

export type RecurringPlan = {
  id: string;
  createdAt: string;
  clinicAddress: string;
  clinicName: string;
  serviceCodes: number[];
  serviceLabels: string[];
  /** Opaque beneficiary reference derived locally; never the identifier. */
  beneficiaryRef: string;
  /** Per-voucher amount in base units (10^-7 USDC), as a decimal string. */
  amountBaseUnits: string;
  intervalDays: number;
  /** YYYY-MM-DD in UTC. */
  startDate: string;
  /** Optional YYYY-MM-DD in UTC; the plan completes after this date. */
  endDate: string | null;
  /** Optional cap on the number of successful runs. */
  maxRuns: number | null;
  /** Voucher validity window, in days from funding. */
  expiryDays: number;
  status: PlanStatus;
  /** ISO timestamp of the next scheduled run. */
  nextRunAt: string;
  lastRunAt: string | null;
  runs: PlanRun[];
};

export type PlanDraft = {
  clinicAddress: string;
  clinicName: string;
  serviceCodes: number[];
  serviceLabels: string[];
  amount: string;
  intervalDays: number;
  startDate: string;
  endDate?: string | null;
  maxRuns?: number | null;
  expiryDays: number;
};

export type PlanErrors = Partial<
  Record<'clinicAddress' | 'serviceCodes' | 'amount' | 'intervalDays' | 'startDate' | 'endDate' | 'maxRuns' | 'expiryDays', string>
>;

const CLINIC_ADDRESS = /^G[A-Z2-7]{55}$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const BENEFICIARY_REF = /^[0-9a-f]{64}$/;
const MAX_INTERVAL_DAYS = 365;
const MAX_RUNS = 1000;

/** Parse a UTC date-only string to midnight UTC, or null when invalid. */
export function parseDateUtc(value: string): number | null {
  if (!DATE_ONLY.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  const timestamp = Date.UTC(year, month - 1, day);
  const date = new Date(timestamp);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return timestamp;
}

/** Format a timestamp as YYYY-MM-DD in UTC. */
export function toDateUtc(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

/** True when a beneficiary reference is a 32-byte lowercase hex value. */
export function isValidBeneficiaryRef(ref: string): boolean {
  return BENEFICIARY_REF.test(ref);
}

/** Validate the funder's plan input, returning field-level messages. */
export function validatePlanDraft(draft: PlanDraft): PlanErrors {
  const errors: PlanErrors = {};

  const clinic = draft.clinicAddress.trim();
  if (!clinic) errors.clinicAddress = 'Choose a clinic.';
  else if (!CLINIC_ADDRESS.test(clinic)) errors.clinicAddress = 'Enter a valid clinic address.';

  const codes = draft.serviceCodes.filter(
    (code) => Number.isInteger(code) && code > 0,
  );
  if (codes.length === 0) errors.serviceCodes = 'Choose at least one service.';

  const amount = draft.amount.trim();
  if (!/^\d+(\.\d+)?$/.test(amount)) {
    errors.amount = 'Enter a valid amount.';
  } else {
    const [, fraction = ''] = amount.split('.');
    if (fraction.length > 7) {
      errors.amount = 'Use no more than 7 decimal places.';
    } else if (toBaseUnits(amount) <= 0n) {
      errors.amount = 'Enter an amount greater than zero.';
    }
  }

  if (
    !Number.isInteger(draft.intervalDays) ||
    draft.intervalDays < 1 ||
    draft.intervalDays > MAX_INTERVAL_DAYS
  ) {
    errors.intervalDays = `Enter a whole number of days from 1 to ${MAX_INTERVAL_DAYS}.`;
  }

  const start = parseDateUtc(draft.startDate);
  if (start === null) errors.startDate = 'Choose a valid start date.';

  const endRaw = (draft.endDate ?? '').trim();
  if (endRaw) {
    const end = parseDateUtc(endRaw);
    if (end === null) errors.endDate = 'Choose a valid end date.';
    else if (start !== null && end < start) {
      errors.endDate = 'The end date must be on or after the start date.';
    }
  }

  const maxRuns = draft.maxRuns ?? null;
  if (
    maxRuns !== null &&
    (!Number.isInteger(maxRuns) || maxRuns < 1 || maxRuns > MAX_RUNS)
  ) {
    errors.maxRuns = `Enter a whole number of runs from 1 to ${MAX_RUNS}, or leave it empty.`;
  }

  if (
    !Number.isInteger(draft.expiryDays) ||
    draft.expiryDays < 1 ||
    draft.expiryDays > MAX_INTERVAL_DAYS
  ) {
    errors.expiryDays = `Enter a voucher validity from 1 to ${MAX_INTERVAL_DAYS} days.`;
  }

  return errors;
}

/** True when the draft has no validation errors. */
export function isPlanDraftValid(draft: PlanDraft): boolean {
  return Object.keys(validatePlanDraft(draft)).length === 0;
}

/** First scheduled run: midnight UTC on the start date. */
export function firstRunAt(startDate: string): string {
  const start = parseDateUtc(startDate);
  if (start === null) throw new Error(`Invalid start date: ${startDate}`);
  return new Date(start).toISOString();
}

/**
 * Advance a scheduled time by whole intervals until it is after `nowMs`.
 * Used after a run so a late payment does not leave the plan stuck due.
 */
export function advanceRunAt(
  fromIso: string,
  intervalDays: number,
  nowMs: number,
): string {
  const from = Date.parse(fromIso);
  if (!Number.isFinite(from)) throw new Error(`Invalid run time: ${fromIso}`);
  const step = intervalDays * DAY_MS;
  if (!Number.isFinite(step) || step <= 0) {
    throw new Error(`Invalid interval: ${intervalDays}`);
  }
  let next = from;
  // A lower bound would be arbitrary; the bound here only stops a runaway
  // loop if a caller passes a huge gap. 100 years of daily runs is enough.
  let guard = 0;
  while (next <= nowMs && guard < 100_000) {
    next += step;
    guard += 1;
  }
  return new Date(next).toISOString();
}

/** True when the plan should be funded now. */
export function isPlanDue(plan: RecurringPlan, nowMs: number): boolean {
  if (plan.status !== 'active') return false;
  const next = Date.parse(plan.nextRunAt);
  return Number.isFinite(next) && next <= nowMs;
}

/** True when a plan has reached its stop conditions. */
export function isPlanFinished(
  plan: Pick<RecurringPlan, 'endDate' | 'maxRuns' | 'runs' | 'nextRunAt'>,
): boolean {
  if (plan.maxRuns !== null && plan.runs.length >= plan.maxRuns) return true;
  if (plan.endDate) {
    const end = parseDateUtc(plan.endDate);
    const next = Date.parse(plan.nextRunAt);
    if (end !== null && Number.isFinite(next) && next > end + DAY_MS - 1) {
      return true;
    }
  }
  return false;
}

/** Build a plan from a validated draft and a derived beneficiary reference. */
export function createPlan(
  draft: PlanDraft,
  beneficiaryRef: string,
  options: { nowMs?: number; id?: string } = {},
): RecurringPlan {
  const errors = validatePlanDraft(draft);
  if (Object.keys(errors).length > 0) {
    throw new Error(`Invalid plan: ${Object.values(errors)[0]}`);
  }
  if (!isValidBeneficiaryRef(beneficiaryRef)) {
    throw new Error('Invalid beneficiary reference.');
  }
  const nowMs = options.nowMs ?? Date.now();
  const id = options.id ?? `plan-${nowMs}-${Math.random().toString(36).slice(2, 10)}`;
  const endDate = (draft.endDate ?? '').trim() || null;
  const maxRuns = draft.maxRuns ?? null;

  const plan: RecurringPlan = {
    id,
    createdAt: new Date(nowMs).toISOString(),
    clinicAddress: draft.clinicAddress.trim(),
    clinicName: draft.clinicName.trim() || draft.clinicAddress.trim(),
    serviceCodes: [...new Set(draft.serviceCodes)],
    serviceLabels: [...draft.serviceLabels],
    beneficiaryRef,
    amountBaseUnits: toBaseUnits(draft.amount).toString(),
    intervalDays: draft.intervalDays,
    startDate: draft.startDate,
    endDate,
    maxRuns,
    expiryDays: draft.expiryDays,
    status: 'active',
    nextRunAt: firstRunAt(draft.startDate),
    lastRunAt: null,
    runs: [],
  };

  if (isPlanFinished(plan)) plan.status = 'completed';
  return plan;
}

/** Record a successful run, advance the schedule and apply stop conditions. */
export function recordPlanRun(
  plan: RecurringPlan,
  run: { voucherIds: string[]; txHashes: string[]; at: string; nowMs?: number },
): RecurringPlan {
  const atMs = Date.parse(run.at);
  if (!Number.isFinite(atMs)) throw new Error('Invalid run timestamp.');
  const nowMs = run.nowMs ?? atMs;
  const runs = [
    { at: run.at, voucherIds: [...run.voucherIds], txHashes: [...run.txHashes] },
    ...plan.runs,
  ].slice(0, 100);
  const nextRunAt = advanceRunAt(plan.nextRunAt, plan.intervalDays, nowMs);
  const updated: RecurringPlan = {
    ...plan,
    runs,
    lastRunAt: run.at,
    nextRunAt,
  };
  if (isPlanFinished(updated)) updated.status = 'completed';
  return updated;
}

/** ISO timestamp for the next scheduled run, or 'completed' marker when done. */
export function planStatusLabel(plan: RecurringPlan): string {
  if (plan.status === 'paused') return 'Paused';
  if (plan.status === 'completed') return 'Completed';
  return isPlanDue(plan, Date.now()) ? 'Due now' : 'Active';
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function parseRun(value: unknown): PlanRun | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const at = asString(raw.at);
  if (!at) return null;
  const voucherIds = Array.isArray(raw.voucherIds)
    ? raw.voucherIds.filter((id): id is string => typeof id === 'string')
    : [];
  const txHashes = Array.isArray(raw.txHashes)
    ? raw.txHashes.filter((hash): hash is string => typeof hash === 'string')
    : [];
  return { at, voucherIds, txHashes };
}

/** Rebuild a plan from untrusted stored JSON; returns null when unusable. */
export function parseStoredPlan(value: unknown): RecurringPlan | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const id = asString(raw.id);
  const createdAt = asString(raw.createdAt);
  const clinicAddress = asString(raw.clinicAddress);
  const beneficiaryRef = asString(raw.beneficiaryRef);
  const amountBaseUnits = asString(raw.amountBaseUnits);
  const startDate = asString(raw.startDate);
  const nextRunAt = asString(raw.nextRunAt);
  if (
    !id ||
    !createdAt ||
    !clinicAddress ||
    !beneficiaryRef ||
    !isValidBeneficiaryRef(beneficiaryRef) ||
    !amountBaseUnits ||
    !/^\d+$/.test(amountBaseUnits) ||
    !startDate ||
    parseDateUtc(startDate) === null ||
    !nextRunAt ||
    !Number.isFinite(Date.parse(nextRunAt))
  ) {
    return null;
  }
  const serviceCodes = Array.isArray(raw.serviceCodes)
    ? raw.serviceCodes.filter(
        (code): code is number => Number.isInteger(code) && (code as number) > 0,
      )
    : [];
  if (serviceCodes.length === 0) return null;
  const status: PlanStatus =
    raw.status === 'paused' || raw.status === 'completed' ? raw.status : 'active';
  const runs = Array.isArray(raw.runs)
    ? raw.runs.map(parseRun).filter((run): run is PlanRun => run !== null)
    : [];
  const intervalDays =
    typeof raw.intervalDays === 'number' && Number.isFinite(raw.intervalDays)
      ? Math.trunc(raw.intervalDays)
      : 0;
  if (intervalDays < 1) return null;
  const expiryDays =
    typeof raw.expiryDays === 'number' && Number.isFinite(raw.expiryDays)
      ? Math.trunc(raw.expiryDays)
      : 30;
  return {
    id,
    createdAt,
    clinicAddress,
    clinicName: asString(raw.clinicName) ?? clinicAddress,
    serviceCodes,
    serviceLabels: Array.isArray(raw.serviceLabels)
      ? raw.serviceLabels.filter((label): label is string => typeof label === 'string')
      : [],
    beneficiaryRef,
    amountBaseUnits,
    intervalDays,
    startDate,
    endDate: asString(raw.endDate),
    maxRuns:
      typeof raw.maxRuns === 'number' && Number.isInteger(raw.maxRuns) && raw.maxRuns > 0
        ? raw.maxRuns
        : null,
    expiryDays,
    status,
    nextRunAt,
    lastRunAt: asString(raw.lastRunAt),
    runs,
  };
}

/** Read plans from local storage. Unreadable or corrupt entries are skipped. */
export function loadPlans(): RecurringPlan[] {
  const raw = getStorageItem(RECURRING_PLANS_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(parseStoredPlan)
      .filter((plan): plan is RecurringPlan => plan !== null);
  } catch {
    return [];
  }
}

/** Write plans to local storage; returns false when storage is unavailable. */
export function savePlans(plans: RecurringPlan[]): boolean {
  try {
    return setStorageItem(RECURRING_PLANS_KEY, JSON.stringify(plans));
  } catch {
    return false;
  }
}

/** Add or replace a plan by id and persist. Returns the next list. */
export function upsertPlan(plan: RecurringPlan): RecurringPlan[] {
  const current = loadPlans();
  const index = current.findIndex((entry) => entry.id === plan.id);
  const next =
    index === -1
      ? [plan, ...current]
      : current.map((entry, i) => (i === index ? plan : entry));
  savePlans(next);
  return next;
}

/** Remove a plan by id and persist. Returns the next list. */
export function removePlan(id: string): RecurringPlan[] {
  const next = loadPlans().filter((plan) => plan.id !== id);
  savePlans(next);
  return next;
}
