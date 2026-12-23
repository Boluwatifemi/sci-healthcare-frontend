'use client';

import { useState } from 'react';

import {
  FEEDBACK_MAX_COMMENT,
  feedbackSummary,
  getFeedback,
  submitFeedback,
  type FeedbackRating,
} from '@/lib/feedback';
import { Alert, Button, Card } from '@/components/ui';

export interface BeneficiaryFeedbackProps {
  voucherId: string;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const RATINGS: FeedbackRating[] = [1, 2, 3, 4, 5];

export function BeneficiaryFeedback({ voucherId, t }: BeneficiaryFeedbackProps) {
  const [existing, setExisting] = useState(() => getFeedback(voucherId));
  const [rating, setRating] = useState<FeedbackRating | null>(null);
  const [comment, setComment] = useState('');
  const [errors, setErrors] = useState<string[]>([]);

  if (existing) {
    const summary = feedbackSummary([existing]);
    return (
      <Card className="space-y-1 p-5 print:hidden">
        <h2 className="text-sm font-semibold">{t('feedback.thanksTitle')}</h2>
        <p className="text-sm text-[var(--color-ink-soft)]">
          {t('feedback.thanksNote', {
            rating: summary.averageRating ?? existing.rating,
          })}
        </p>
        {existing.comment && (
          <p className="mt-1 text-xs text-[var(--color-ink-soft)]">“{existing.comment}”</p>
        )}
      </Card>
    );
  }

  function handleSubmit() {
    const result = submitFeedback({
      voucherId,
      rating: rating ?? 0,
      comment,
    });
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    setExisting(result.feedback);
  }

  return (
    <Card className="space-y-3 p-5 print:hidden">
      <div>
        <h2 className="text-sm font-semibold">{t('feedback.title')}</h2>
        <p className="mt-1 text-xs text-[var(--color-ink-soft)]">{t('feedback.note')}</p>
      </div>

      <fieldset>
        <legend className="text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
          {t('feedback.rating')}
        </legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {RATINGS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={rating === value}
              aria-label={t('feedback.rate', { rating: value })}
              onClick={() => {
                setRating(value);
                setErrors([]);
              }}
              className={`min-w-11 rounded-lg border px-3 py-2 text-sm font-medium transition ${
                rating === value
                  ? 'border-transparent bg-[var(--color-brand)] text-[var(--color-brand-text)]'
                  : 'border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink-soft)] hover:bg-[var(--color-canvas)]'
              }`}
            >
              {value} ★
            </button>
          ))}
        </div>
      </fieldset>

      <label className="block">
        <span className="block text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
          {t('feedback.comment')}
        </span>
        <textarea
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          maxLength={FEEDBACK_MAX_COMMENT}
          rows={3}
          placeholder={t('feedback.commentPlaceholder')}
          className="mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
        />
        <span className="mt-1 block text-end text-[11px] text-[var(--color-ink-soft)]">
          {comment.length}/{FEEDBACK_MAX_COMMENT}
        </span>
      </label>

      {errors.length > 0 && (
        <Alert>
          <ul className="list-inside list-disc space-y-0.5">
            {errors.map((error) => (
              <li key={error}>{t(error)}</li>
            ))}
          </ul>
        </Alert>
      )}

      <Button disabled={rating === null} onClick={handleSubmit}>
        {t('feedback.submit')}
      </Button>
    </Card>
  );
}
