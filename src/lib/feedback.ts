/**
 * Post-redemption feedback (#581).
 *
 * After a voucher settles, the beneficiary can rate the visit (1-5) and
 * leave a short comment. Feedback is stored per voucher on this device; the
 * comment is plain text and is rendered with React escaping, never as HTML.
 */

import { getStorageItem, setStorageItem, STORAGE_KEYS } from './storage';

export const FEEDBACK_MIN_RATING = 1;
export const FEEDBACK_MAX_RATING = 5;
export const FEEDBACK_MAX_COMMENT = 500;

export type FeedbackRating = 1 | 2 | 3 | 4 | 5;

export type BeneficiaryFeedback = {
  voucherId: string;
  rating: FeedbackRating;
  comment: string;
  submittedAt: string;
};

export type NewFeedback = {
  voucherId: string;
  rating: number;
  comment?: string;
};

type FeedbackStore = Record<string, BeneficiaryFeedback>;

function readStore(): FeedbackStore {
  const raw = getStorageItem(STORAGE_KEYS.BENEFICIARY_FEEDBACK);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const store: FeedbackStore = {};
    for (const [voucherId, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof (entry as BeneficiaryFeedback).rating === 'number' &&
        typeof (entry as BeneficiaryFeedback).submittedAt === 'string'
      ) {
        store[voucherId] = entry as BeneficiaryFeedback;
      }
    }
    return store;
  } catch {
    return {};
  }
}

function writeStore(store: FeedbackStore): boolean {
  return setStorageItem(STORAGE_KEYS.BENEFICIARY_FEEDBACK, JSON.stringify(store));
}

export function validateFeedback(input: NewFeedback): string[] {
  const errors: string[] = [];
  if (!input.voucherId.trim()) errors.push('feedback.errorVoucher');
  if (
    !Number.isInteger(input.rating) ||
    input.rating < FEEDBACK_MIN_RATING ||
    input.rating > FEEDBACK_MAX_RATING
  ) {
    errors.push('feedback.errorRating');
  }
  if ((input.comment ?? '').length > FEEDBACK_MAX_COMMENT) {
    errors.push('feedback.errorComment');
  }
  return errors;
}

export function submitFeedback(
  input: NewFeedback,
  now: number | Date = Date.now(),
): { ok: true; feedback: BeneficiaryFeedback } | { ok: false; errors: string[] } {
  const errors = validateFeedback(input);
  if (errors.length > 0) return { ok: false, errors };

  const feedback: BeneficiaryFeedback = {
    voucherId: input.voucherId.trim(),
    rating: input.rating as FeedbackRating,
    comment: (input.comment ?? '').trim(),
    submittedAt: new Date(now instanceof Date ? now.getTime() : now).toISOString(),
  };
  const store = readStore();
  store[feedback.voucherId] = feedback;
  if (!writeStore(store)) return { ok: false, errors: ['feedback.errorStorage'] };
  return { ok: true, feedback };
}

export function getFeedback(voucherId: string): BeneficiaryFeedback | null {
  return readStore()[voucherId] ?? null;
}

export function listFeedback(): BeneficiaryFeedback[] {
  return Object.values(readStore()).sort((a, b) =>
    b.submittedAt.localeCompare(a.submittedAt),
  );
}

export function feedbackSummary(entries: readonly BeneficiaryFeedback[] = listFeedback()): {
  count: number;
  averageRating: number | null;
} {
  if (entries.length === 0) return { count: 0, averageRating: null };
  const total = entries.reduce((sum, entry) => sum + entry.rating, 0);
  return {
    count: entries.length,
    averageRating: Math.round((total / entries.length) * 10) / 10,
  };
}
