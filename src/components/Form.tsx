'use client';

import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

/**
 * Shared form primitives (#574).
 *
 * Every form in the app repeated the same markup: an uppercase label, a
 * bordered input, an error line linked with `aria-describedby`, and a hint
 * when the field is valid. These components own that structure once, so a
 * new form gets consistent labels, validation errors and accessible wiring
 * without copying the same JSX.
 */

const LABEL_CLASS =
  'text-xs tracking-wide text-[var(--color-ink-soft)] uppercase';
const CONTROL_CLASS =
  'w-full rounded-lg border bg-[var(--color-surface)] px-3 py-2 text-sm';
const ERROR_TEXT = 'mt-1 block text-xs text-red-600';
const HINT_TEXT = 'mt-1 block text-xs text-[var(--color-ink-soft)]';

type FieldChromeProps = {
  label: string;
  error?: string | null | undefined;
  hint?: ReactNode;
  hideLabel?: boolean | undefined;
  containerClassName?: string | undefined;
  children: ReactNode;
};

function FieldChrome({
  label,
  htmlFor,
  error,
  hint,
  hideLabel,
  containerClassName = 'block',
  children,
}: FieldChromeProps & { htmlFor: string }) {
  return (
    <div className={containerClassName}>
      <label htmlFor={htmlFor} className="block">
        <span className={hideLabel ? 'sr-only' : LABEL_CLASS}>{label}</span>
      </label>
      {children}
      {error ? (
        <span id={`${htmlFor}-error`} className={ERROR_TEXT}>
          {error}
        </span>
      ) : hint ? (
        <span id={`${htmlFor}-hint`} className={HINT_TEXT}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}

function describedBy(
  id: string,
  error: string | null | undefined,
  hint: ReactNode,
): string | undefined {
  if (error) return `${id}-error`;
  if (hint) return `${id}-hint`;
  return undefined;
}

function borderClass(error: string | null | undefined): string {
  return error ? 'border-red-500' : 'border-[var(--color-line)]';
}

export interface TextInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'id'
> {
  label: string;
  id?: string;
  error?: string | null | undefined;
  hint?: ReactNode;
  hideLabel?: boolean | undefined;
  containerClassName?: string | undefined;
  /** Content aligned with the input, e.g. a Generate button. */
  action?: ReactNode;
  /** Extra content below the input, e.g. balance or fee details. */
  after?: ReactNode;
}

export function TextInput({
  label,
  id: providedId,
  error,
  hint,
  hideLabel,
  containerClassName,
  action,
  after,
  className = '',
  ...inputProps
}: TextInputProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;

  return (
    <FieldChrome
      label={label}
      htmlFor={id}
      error={error}
      hint={hint}
      hideLabel={hideLabel}
      containerClassName={containerClassName}
    >
      <div className={action ? 'mt-1 flex gap-2' : 'mt-1'}>
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, error, hint)}
          className={`${CONTROL_CLASS} ${borderClass(error)} ${
            action ? 'min-w-0 flex-1' : ''
          } ${className}`}
          {...inputProps}
        />
        {action}
      </div>
      {after}
    </FieldChrome>
  );
}

export interface SelectFieldProps extends Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  'id'
> {
  label: string;
  id?: string;
  error?: string | null | undefined;
  hint?: ReactNode;
  hideLabel?: boolean | undefined;
  containerClassName?: string | undefined;
  options?: ReadonlyArray<{ value: string; label: string }>;
}

export function SelectField({
  label,
  id: providedId,
  error,
  hint,
  hideLabel,
  containerClassName,
  options,
  children,
  className = '',
  ...selectProps
}: SelectFieldProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;

  return (
    <FieldChrome
      label={label}
      htmlFor={id}
      error={error}
      hint={hint}
      hideLabel={hideLabel}
      containerClassName={containerClassName}
    >
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={`${CONTROL_CLASS} mt-1 ${borderClass(error)} ${className}`}
        {...selectProps}
      >
        {options?.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
        {children}
      </select>
    </FieldChrome>
  );
}

export interface TextAreaFieldProps extends Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'id'
> {
  label: string;
  id?: string;
  error?: string | null | undefined;
  hint?: ReactNode;
  hideLabel?: boolean | undefined;
  containerClassName?: string | undefined;
}

export function TextAreaField({
  label,
  id: providedId,
  error,
  hint,
  hideLabel,
  containerClassName,
  className = '',
  ...textareaProps
}: TextAreaFieldProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;

  return (
    <FieldChrome
      label={label}
      htmlFor={id}
      error={error}
      hint={hint}
      hideLabel={hideLabel}
      containerClassName={containerClassName}
    >
      <textarea
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={`${CONTROL_CLASS} mt-1 ${borderClass(error)} ${className}`}
        {...textareaProps}
      />
    </FieldChrome>
  );
}

export interface CheckboxFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'id' | 'type'
> {
  label: ReactNode;
  id?: string;
  error?: string | null | undefined;
  hint?: ReactNode;
  containerClassName?: string | undefined;
}

export function CheckboxField({
  label,
  id: providedId,
  error,
  hint,
  containerClassName = 'space-y-2 text-sm',
  className = '',
  ...inputProps
}: CheckboxFieldProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;

  return (
    <div className={containerClassName}>
      <label className="flex items-start gap-2">
        <input
          id={id}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, error, hint)}
          className={className}
          {...inputProps}
        />
        <span>{label}</span>
      </label>
      {error ? (
        <span id={`${id}-error`} className={ERROR_TEXT}>
          {error}
        </span>
      ) : hint ? (
        <span id={`${id}-hint`} className={HINT_TEXT}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}
