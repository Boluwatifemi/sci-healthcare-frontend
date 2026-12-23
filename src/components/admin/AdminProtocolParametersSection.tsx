'use client';

import { useMemo, useState } from 'react';

import {
  DEFAULT_PROTOCOL_PARAMETERS,
  diffProtocolParameters,
  loadProtocolParameters,
  PARAMETER_KEYS,
  PARAMETER_LIMITS,
  parseParameterInput,
  saveProtocolParameters,
  validateProtocolParameters,
  type ProtocolParameterKey,
  type ProtocolParameters,
} from '@/lib/protocol-parameters';
import { Alert, Button, Card } from '@/components/ui';

export interface AdminProtocolParametersSectionProps {
  t: (key: string, params?: Record<string, string | number>) => string;
}

function toDraft(params: ProtocolParameters): Record<ProtocolParameterKey, string> {
  const draft = {} as Record<ProtocolParameterKey, string>;
  for (const key of PARAMETER_KEYS) draft[key] = String(params[key]);
  return draft;
}

export function AdminProtocolParametersSection({
  t,
}: AdminProtocolParametersSectionProps) {
  const [saved, setSaved] = useState<ProtocolParameters>(() => loadProtocolParameters());
  const [draft, setDraft] = useState<Record<ProtocolParameterKey, string>>(() =>
    toDraft(loadProtocolParameters()),
  );
  const [confirming, setConfirming] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const parsed = useMemo(() => {
    const values = {} as ProtocolParameters;
    const errors: Partial<Record<ProtocolParameterKey, string>> = {};
    for (const key of PARAMETER_KEYS) {
      const value = parseParameterInput(draft[key]);
      if (value === null) {
        (values as Record<string, number>)[key] = Number.NaN;
        errors[key] = `adminParams.error.${key}`;
      } else {
        (values as Record<string, number>)[key] = value;
      }
    }
    return { values, errors };
  }, [draft]);

  const validationErrors = useMemo(() => {
    const merged = { ...parsed.errors };
    const validated = validateProtocolParameters(parsed.values);
    for (const [key, message] of Object.entries(validated)) {
      if (message) merged[key as ProtocolParameterKey] = message;
    }
    return merged;
  }, [parsed]);

  const hasErrors = Object.keys(validationErrors).length > 0;
  const changes = useMemo(
    () => (hasErrors ? [] : diffProtocolParameters(saved, parsed.values)),
    [hasErrors, saved, parsed],
  );
  const dirty = changes.length > 0;

  function update(key: ProtocolParameterKey, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
    setConfirming(false);
    setSavedNotice(false);
  }

  function resetDraft() {
    setDraft(toDraft(saved));
    setConfirming(false);
    setSavedNotice(false);
  }

  function confirmSave() {
    if (hasErrors || !dirty) return;
    if (!saveProtocolParameters(parsed.values)) return;
    setSaved(parsed.values);
    setConfirming(false);
    setSavedNotice(true);
  }

  function restoreDefaults() {
    setDraft(toDraft(DEFAULT_PROTOCOL_PARAMETERS));
    setConfirming(false);
    setSavedNotice(false);
  }

  return (
    <section aria-labelledby="protocol-parameters-heading" className="space-y-3">
      <div>
        <h2 id="protocol-parameters-heading" className="text-lg font-semibold">
          {t('adminParams.title')}
        </h2>
        <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
          {t('adminParams.note')}
        </p>
      </div>

      <Card className="space-y-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PARAMETER_KEYS.map((key) => {
            const limits = PARAMETER_LIMITS[key];
            const error = validationErrors[key];
            const inputId = `protocol-param-${key}`;
            return (
              <label key={key} htmlFor={inputId} className="block">
                <span className="block text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
                  {t(`adminParams.fields.${key}`)}
                </span>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    id={inputId}
                    type="number"
                    inputMode="numeric"
                    min={limits.min}
                    max={limits.max}
                    step={limits.step}
                    value={draft[key]}
                    onChange={(event) => update(key, event.target.value)}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? `${inputId}-error` : undefined}
                    className="mono w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
                  />
                  <span className="shrink-0 text-xs text-[var(--color-ink-soft)]">
                    {t(`adminParams.units.${limits.unit}`)}
                  </span>
                </div>
                <span className="mt-1 block text-[11px] text-[var(--color-ink-soft)]">
                  {t('adminParams.range', { min: limits.min, max: limits.max })}
                </span>
                {error && (
                  <span
                    id={`${inputId}-error`}
                    role="alert"
                    className="mt-1 block text-xs text-[var(--color-danger)]"
                  >
                    {t(error)}
                  </span>
                )}
              </label>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={resetDraft} disabled={!dirty}>
            {t('adminParams.reset')}
          </Button>
          <Button variant="ghost" onClick={restoreDefaults}>
            {t('adminParams.defaults')}
          </Button>
          <Button disabled={hasErrors || !dirty || confirming} onClick={() => setConfirming(true)}>
            {t('adminParams.preview')}
          </Button>
        </div>

        {!hasErrors && !dirty && (
          <p className="text-xs text-[var(--color-ink-soft)]">
            {t('adminParams.noChanges')}
          </p>
        )}

        {confirming && dirty && !hasErrors && (
          <div
            role="region"
            aria-label={t('adminParams.previewTitle')}
            className="space-y-3 rounded-lg border border-[var(--color-line)] bg-[var(--color-canvas)] p-4"
          >
            <h3 className="text-sm font-semibold">{t('adminParams.previewTitle')}</h3>
            <table className="w-full text-xs">
              <thead className="border-b border-[var(--color-line)] uppercase text-[var(--color-ink-soft)]">
                <tr>
                  <th scope="col" className="py-1.5 text-start font-medium">
                    {t('adminParams.parameter')}
                  </th>
                  <th scope="col" className="py-1.5 text-end font-medium">
                    {t('adminParams.current')}
                  </th>
                  <th scope="col" className="py-1.5 text-end font-medium">
                    {t('adminParams.proposed')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-line)]">
                {changes.map((change) => (
                  <tr key={change.key}>
                    <td className="py-1.5">{t(`adminParams.fields.${change.key}`)}</td>
                    <td className="py-1.5 text-end font-mono tabular-nums">{change.from}</td>
                    <td className="py-1.5 text-end font-mono font-semibold tabular-nums">
                      {change.to}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-[var(--color-ink-soft)]">
              {t('adminParams.confirmNote', { count: changes.length })}
            </p>
            <Alert kind="info">{t('adminParams.localNote')}</Alert>
            <div className="flex flex-wrap gap-2">
              <Button onClick={confirmSave}>{t('adminParams.confirm')}</Button>
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                {t('adminParams.cancel')}
              </Button>
            </div>
          </div>
        )}

        {savedNotice && (
          <Alert kind="success">{t('adminParams.saved')}</Alert>
        )}
      </Card>
    </section>
  );
}
