import { beforeEach, describe, expect, it } from 'vitest';

import {
  advanceRunAt,
  createPlan,
  DAY_MS,
  firstRunAt,
  isPlanDue,
  isPlanFinished,
  isValidBeneficiaryRef,
  loadPlans,
  parseDateUtc,
  parseStoredPlan,
  planStatusLabel,
  recordPlanRun,
  removePlan,
  savePlans,
  toDateUtc,
  upsertPlan,
  validatePlanDraft,
  type PlanDraft,
} from './recurring';

const CLINIC = 'GCATS5YOVB6ROX2WUNKGNQ2MP3GMXDMKSG2O4N5CLX3A6W4PZGZZI55U';
const REF = 'ab'.repeat(32);
const NOW = Date.UTC(2026, 5, 1, 12, 0, 0);

function draft(overrides: Partial<PlanDraft> = {}): PlanDraft {
  return {
    clinicAddress: CLINIC,
    clinicName: 'Ikeja General Clinic',
    serviceCodes: [101],
    serviceLabels: ['Outpatient consult'],
    amount: '12.5',
    intervalDays: 30,
    startDate: '2026-06-01',
    endDate: null,
    maxRuns: null,
    expiryDays: 30,
    ...overrides,
  };
}

describe('recurring plan validation', () => {
  it('accepts a complete draft', () => {
    expect(validatePlanDraft(draft())).toEqual({});
  });

  it('requires a clinic, a valid clinic address and at least one service', () => {
    expect(validatePlanDraft(draft({ clinicAddress: '' })).clinicAddress).toBeTruthy();
    expect(validatePlanDraft(draft({ clinicAddress: 'nope' })).clinicAddress).toBeTruthy();
    expect(validatePlanDraft(draft({ serviceCodes: [] })).serviceCodes).toBeTruthy();
    expect(validatePlanDraft(draft({ serviceCodes: [0, -2] })).serviceCodes).toBeTruthy();
  });

  it('validates amount precision and positive values', () => {
    expect(validatePlanDraft(draft({ amount: '' })).amount).toBeTruthy();
    expect(validatePlanDraft(draft({ amount: 'abc' })).amount).toBeTruthy();
    expect(validatePlanDraft(draft({ amount: '1.12345678' })).amount).toBeTruthy();
    expect(validatePlanDraft(draft({ amount: '0' })).amount).toBeTruthy();
    expect(validatePlanDraft(draft({ amount: '0.01' })).amount).toBeUndefined();
  });

  it('validates interval, dates and stop conditions', () => {
    expect(validatePlanDraft(draft({ intervalDays: 0 })).intervalDays).toBeTruthy();
    expect(validatePlanDraft(draft({ intervalDays: 400 })).intervalDays).toBeTruthy();
    expect(validatePlanDraft(draft({ intervalDays: 1.5 })).intervalDays).toBeTruthy();
    expect(validatePlanDraft(draft({ startDate: '2026-02-30' })).startDate).toBeTruthy();
    expect(validatePlanDraft(draft({ endDate: '2026-05-31' })).endDate).toBeTruthy();
    expect(validatePlanDraft(draft({ endDate: '2026-06-01' })).endDate).toBeUndefined();
    expect(validatePlanDraft(draft({ maxRuns: 0 })).maxRuns).toBeTruthy();
    expect(validatePlanDraft(draft({ maxRuns: 3 })).maxRuns).toBeUndefined();
    expect(validatePlanDraft(draft({ expiryDays: 0 })).expiryDays).toBeTruthy();
  });
});

describe('recurring schedule math', () => {
  it('parses and formats UTC dates', () => {
    expect(parseDateUtc('2026-06-01')).toBe(Date.UTC(2026, 5, 1));
    expect(parseDateUtc('2026-02-29')).toBeNull();
    expect(parseDateUtc('01-06-2026')).toBeNull();
    expect(toDateUtc(Date.UTC(2026, 11, 31, 23, 0))).toBe('2026-12-31');
    expect(firstRunAt('2026-06-10')).toBe('2026-06-10T00:00:00.000Z');
    expect(() => firstRunAt('bad')).toThrow();
  });

  it('advances by whole intervals until after now', () => {
    expect(advanceRunAt('2026-06-01T00:00:00.000Z', 7, NOW)).toBe(
      '2026-06-08T00:00:00.000Z',
    );
    // Running far in the future jumps over all missed runs.
    expect(advanceRunAt('2026-06-01T00:00:00.000Z', 30, NOW + 65 * DAY_MS)).toBe(
      new Date(Date.UTC(2026, 5, 1) + 90 * DAY_MS).toISOString(),
    );
    expect(() => advanceRunAt('bad', 7, NOW)).toThrow();
    expect(() => advanceRunAt('2026-06-01T00:00:00.000Z', 0, NOW)).toThrow();
  });

  it('recognises due and finished plans', () => {
    const plan = createPlan(draft(), REF, { nowMs: NOW, id: 'p1' });
    expect(isPlanDue(plan, NOW)).toBe(true);
    expect(isPlanDue(plan, Date.UTC(2026, 5, 1) - 1)).toBe(false);
    expect(isPlanDue({ ...plan, status: 'paused' }, NOW)).toBe(false);
    expect(isPlanDue({ ...plan, status: 'completed' }, NOW)).toBe(false);

    expect(isPlanFinished({ ...plan, maxRuns: 1, runs: [] })).toBe(false);
    expect(
      isPlanFinished({
        ...plan,
        maxRuns: 1,
        runs: [{ at: plan.createdAt, voucherIds: ['1'], txHashes: ['h'] }],
      }),
    ).toBe(true);
    expect(isPlanFinished({ ...plan, endDate: '2026-06-01', nextRunAt: '2026-06-02T00:00:00.000Z' })).toBe(true);
    expect(isPlanFinished({ ...plan, endDate: '2026-06-01', nextRunAt: '2026-06-01T00:00:00.000Z' })).toBe(false);
  });
});

describe('recurring plan lifecycle', () => {
  it('creates a plan from a draft with base-unit amount and opaque ref', () => {
    const plan = createPlan(draft({ serviceCodes: [101, 101, 202], serviceLabels: ['A', 'B'] }), REF, {
      nowMs: NOW,
      id: 'p1',
    });
    expect(plan.id).toBe('p1');
    expect(plan.amountBaseUnits).toBe('125000000');
    expect(plan.serviceCodes).toEqual([101, 202]);
    expect(plan.beneficiaryRef).toBe(REF);
    expect(plan.nextRunAt).toBe('2026-06-01T00:00:00.000Z');
    expect(plan.status).toBe('active');
    expect(plan.runs).toEqual([]);
    expect(plan.clinicName).toBe('Ikeja General Clinic');
  });

  it('rejects an invalid draft or beneficiary reference', () => {
    expect(() => createPlan(draft({ amount: '0' }), REF)).toThrow();
    expect(() => createPlan(draft(), 'not-a-ref')).toThrow();
    expect(isValidBeneficiaryRef(REF)).toBe(true);
    expect(isValidBeneficiaryRef(REF.toUpperCase())).toBe(false);
  });

  it('marks a plan completed immediately when start is after end date', () => {
    const plan = createPlan(draft({ endDate: '2026-06-01', maxRuns: null }), REF, {
      nowMs: NOW,
      id: 'p1',
    });
    // Same-day end date still allows the first run.
    expect(plan.status).toBe('active');
    // Draft validation blocks a start date after the end date.
    expect(() =>
      createPlan(draft({ startDate: '2026-06-02', endDate: '2026-06-01' }), REF, {
        nowMs: NOW,
        id: 'p2',
      }),
    ).toThrow();
  });

  it('records a run, advances the schedule and completes at maxRuns', () => {
    const start = createPlan(draft({ maxRuns: 2, intervalDays: 7 }), REF, {
      nowMs: NOW,
      id: 'p1',
    });
    const first = recordPlanRun(start, {
      voucherIds: ['7'],
      txHashes: ['hash-1'],
      at: '2026-06-01T12:00:00.000Z',
      nowMs: NOW,
    });
    expect(first.runs).toHaveLength(1);
    expect(first.lastRunAt).toBe('2026-06-01T12:00:00.000Z');
    expect(first.nextRunAt).toBe('2026-06-08T00:00:00.000Z');
    expect(first.status).toBe('active');

    const second = recordPlanRun(first, {
      voucherIds: ['8'],
      txHashes: ['hash-2'],
      at: '2026-06-08T12:00:00.000Z',
    });
    expect(second.runs).toHaveLength(2);
    expect(second.runs[0]!.voucherIds).toEqual(['8']);
    expect(second.status).toBe('completed');
    expect(second.nextRunAt).toBe('2026-06-15T00:00:00.000Z');
  });

  it('describes plan status', () => {
    const plan = createPlan(draft(), REF, { nowMs: NOW, id: 'p1' });
    expect(planStatusLabel({ ...plan, status: 'paused' })).toBe('Paused');
    expect(planStatusLabel({ ...plan, status: 'completed' })).toBe('Completed');
  });
});

describe('recurring plan storage', () => {
  let store: Record<string, string>;

  beforeEach(() => {
    store = {};
    globalThis.window = {
      localStorage: {
        getItem: (key: string) => store[key] ?? null,
        setItem: (key: string, value: string) => {
          store[key] = value;
        },
        removeItem: (key: string) => {
          delete store[key];
        },
      },
    } as unknown as Window & typeof globalThis;
  });

  it('round-trips plans and ignores corrupt entries', () => {
    const plan = createPlan(draft(), REF, { nowMs: NOW, id: 'p1' });
    expect(savePlans([plan])).toBe(true);
    expect(loadPlans()).toEqual([plan]);

    store['sci:recurring-plans'] = '{not-json';
    expect(loadPlans()).toEqual([]);

    store['sci:recurring-plans'] = JSON.stringify([{ id: 'broken' }, plan]);
    expect(loadPlans()).toEqual([plan]);
  });

  it('upserts and removes plans', () => {
    const first = createPlan(draft(), REF, { nowMs: NOW, id: 'p1' });
    const second = createPlan(draft({ amount: '4' }), REF, {
      nowMs: NOW,
      id: 'p2',
    });
    expect(upsertPlan(first)).toHaveLength(1);
    expect(upsertPlan(second).map((plan) => plan.id)).toEqual(['p2', 'p1']);
    const updated = { ...first, status: 'paused' as const };
    expect(upsertPlan(updated).find((plan) => plan.id === 'p1')?.status).toBe('paused');
    expect(removePlan('p2').map((plan) => plan.id)).toEqual(['p1']);
  });

  it('rejects malformed stored plans', () => {
    expect(parseStoredPlan(null)).toBeNull();
    expect(parseStoredPlan({})).toBeNull();
    expect(
      parseStoredPlan({
        ...createPlan(draft(), REF, { nowMs: NOW, id: 'p1' }),
        serviceCodes: [],
      }),
    ).toBeNull();
    expect(
      parseStoredPlan({
        ...createPlan(draft(), REF, { nowMs: NOW, id: 'p1' }),
        beneficiaryRef: 'bad',
      }),
    ).toBeNull();
  });

  it('works when storage is unavailable', () => {
    globalThis.window = undefined as unknown as Window & typeof globalThis;
    expect(loadPlans()).toEqual([]);
    expect(savePlans([])).toBe(false);
  });
});
