// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import {
  feedbackSummary,
  getFeedback,
  listFeedback,
  submitFeedback,
  validateFeedback,
} from './feedback';

describe('beneficiary feedback', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('validates rating and comment length', () => {
    expect(validateFeedback({ voucherId: '1', rating: 5, comment: 'Great care' })).toEqual([]);
    expect(validateFeedback({ voucherId: '1', rating: 0 })).toContain('feedback.errorRating');
    expect(validateFeedback({ voucherId: '1', rating: 6 })).toContain('feedback.errorRating');
    expect(
      validateFeedback({ voucherId: '1', rating: 4, comment: 'x'.repeat(501) }),
    ).toContain('feedback.errorComment');
  });

  it('stores one feedback entry per voucher and summarises ratings', () => {
    const first = submitFeedback(
      { voucherId: '1', rating: 5, comment: 'Kind staff' },
      new Date('2026-06-01T10:00:00Z'),
    );
    expect(first.ok).toBe(true);
    const second = submitFeedback(
      { voucherId: '2', rating: 3 },
      new Date('2026-06-02T10:00:00Z'),
    );
    expect(second.ok).toBe(true);

    expect(getFeedback('1')?.comment).toBe('Kind staff');
    expect(listFeedback().map((entry) => entry.voucherId)).toEqual(['2', '1']);
    expect(feedbackSummary()).toEqual({ count: 2, averageRating: 4 });

    const updated = submitFeedback({ voucherId: '1', rating: 1 }, new Date('2026-06-03T10:00:00Z'));
    expect(updated.ok).toBe(true);
    expect(getFeedback('1')?.rating).toBe(1);
    expect(feedbackSummary().count).toBe(2);
  });

  it('rejects invalid input without saving', () => {
    const result = submitFeedback({ voucherId: '9', rating: 9 });
    expect(result.ok).toBe(false);
    expect(getFeedback('9')).toBeNull();
  });
});
