'use client';

import { useId, useState, type ReactNode } from 'react';

import { Button } from '@/components/ui';
import { useLocaleContext } from '@/i18n/LocaleContext';

export type FormStep = {
  id: string;
  title: string;
  content: ReactNode;
  /** Return an error message to block Next, or null when the step is valid. */
  validate?: (() => string | null) | undefined;
};

/**
 * A form split into steps (#555).
 *
 * The progress bar and the step list show where the user is. Next runs the
 * current step's `validate` and stays put with the message when it fails, so
 * nothing is ever submitted from a step that was skipped. Back never validates:
 * going back must not be blocked by a half-filled step. The last step shows
 * Submit instead of Next and calls `onSubmit` once every step has passed.
 */
export function MultiStepForm({
  steps,
  onSubmit,
}: {
  steps: FormStep[];
  onSubmit: () => void;
}) {
  const { t } = useLocaleContext();
  const [index, setIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  // `index` only moves between existing steps.
  const step = steps[index]!;
  const last = index === steps.length - 1;

  function next() {
    const problem = step.validate?.() ?? null;
    setError(problem);
    if (problem) return;
    if (last) onSubmit();
    else setIndex(index + 1);
  }

  function back() {
    setError(null);
    setIndex(index - 1);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        next();
      }}
      className="space-y-4"
    >
      <div
        role="progressbar"
        aria-label={step.title}
        aria-valuemin={1}
        aria-valuemax={steps.length}
        aria-valuenow={index + 1}
        aria-valuetext={t('components.multiStep.progress', {
          current: index + 1,
          total: steps.length,
        })}
        className="h-2 overflow-hidden rounded-full bg-[var(--color-line)]"
      >
        <div
          className="h-full bg-[var(--color-brand)] transition-all"
          style={{ width: `${((index + 1) / steps.length) * 100}%` }}
        />
      </div>
      <ol className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {steps.map((s, i) => (
          <li
            key={s.id}
            aria-current={i === index ? 'step' : undefined}
            className={
              i === index
                ? 'font-semibold text-[var(--color-ink)]'
                : 'text-[var(--color-ink-soft)]'
            }
          >
            {i + 1}. {s.title}
          </li>
        ))}
      </ol>
      <fieldset
        className="space-y-3"
        aria-describedby={error ? errorId : undefined}
      >
        <legend className="sr-only">{step.title}</legend>
        {step.content}
      </fieldset>
      {error && (
        <p id={errorId} role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        {index > 0 && (
          <Button variant="ghost" onClick={back}>
            {t('components.multiStep.back')}
          </Button>
        )}
        <Button type="submit">
          {last
            ? t('components.multiStep.submit')
            : t('components.multiStep.next')}
        </Button>
      </div>
    </form>
  );
}
