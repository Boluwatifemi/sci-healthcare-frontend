'use client';

import { useId, useState } from 'react';

import { useLocaleContext } from '@/i18n/LocaleContext';
import {
  cleanFilters,
  MAX_PRESET_NAME,
  MAX_PRESETS,
  removePreset,
  sameFilters,
  savePreset,
  usePresets,
  type PresetFilters,
  type PresetScope,
  type SavePresetResult,
} from '@/lib/filter-presets';

import { Button } from './ui';

/**
 * Saved filter presets for one list (#515): a chip per preset that applies it
 * in one click, and a form to name the filters in use now.
 *
 * Renders nothing until there is a preset to apply or a filter to save, so an
 * unfiltered list looks the same as before.
 */
export function FilterPresets({
  scope,
  current,
  onApply,
}: {
  scope: PresetScope;
  /** The filters in use now; empty values count as unset. */
  current: Readonly<Record<string, string | null>>;
  /** Replaces every filter of the list with the preset's. */
  onApply: (filters: PresetFilters) => void;
}) {
  const { t } = useLocaleContext();
  const presets = usePresets(scope);
  const inputId = useId();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [status, setStatus] = useState<{
    result: SavePresetResult | 'removed';
    name: string;
  } | null>(null);

  const filters = cleanFilters(scope, current);
  const hasFilters = Object.keys(filters).length > 0;
  const alreadySaved = presets.some((p) => sameFilters(p.filters, filters));
  const canSave = hasFilters && !alreadySaved;

  if (presets.length === 0 && !hasFilters && !status) return null;

  function save(e: React.FormEvent) {
    e.preventDefault();
    const result = savePreset(scope, name, filters);
    setStatus({ result, name: name.trim() });
    if (result === 'saved' || result === 'updated') {
      setNaming(false);
      setName('');
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {presets.length > 0 && (
          <ul
            aria-label={t('filterPresets.label')}
            className="flex flex-wrap gap-2"
          >
            {presets.map((preset) => {
              const active = sameFilters(preset.filters, filters);
              return (
                <li
                  key={preset.name}
                  className={`inline-flex items-center rounded-full border text-xs font-medium ${
                    active
                      ? 'border-transparent bg-[var(--color-brand)] text-[var(--color-brand-text)]'
                      : 'border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink)]'
                  }`}
                >
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setStatus(null);
                      onApply(preset.filters);
                    }}
                    className="rounded-full py-1.5 ps-3 pe-1 max-sm:min-h-11"
                  >
                    {preset.name}
                  </button>
                  <button
                    type="button"
                    aria-label={t('filterPresets.remove', {
                      name: preset.name,
                    })}
                    onClick={() => {
                      const ok = removePreset(scope, preset.name);
                      setStatus({
                        result: ok ? 'removed' : 'failed',
                        name: preset.name,
                      });
                    }}
                    className="rounded-full py-1.5 ps-1 pe-2.5 opacity-70 hover:opacity-100 max-sm:min-h-11 max-sm:min-w-8"
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {canSave && !naming && (
          <Button
            variant="ghost"
            className="px-3 py-1.5 text-xs"
            onClick={() => {
              setStatus(null);
              setNaming(true);
            }}
          >
            {t('filterPresets.saveCurrent')}
          </Button>
        )}
      </div>

      {canSave && naming && (
        <form onSubmit={save} className="flex flex-wrap items-end gap-2">
          <div>
            <label
              htmlFor={inputId}
              className="block text-xs text-[var(--color-ink-soft)]"
            >
              {t('filterPresets.nameLabel')}
            </label>
            <input
              id={inputId}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={MAX_PRESET_NAME}
              autoComplete="off"
              className="mt-1 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-1.5 text-sm"
            />
          </div>
          <Button
            type="submit"
            disabled={!name.trim()}
            className="px-3 py-1.5 text-xs"
          >
            {t('filterPresets.save')}
          </Button>
          <Button
            variant="ghost"
            className="px-3 py-1.5 text-xs"
            onClick={() => {
              setNaming(false);
              setName('');
            }}
          >
            {t('filterPresets.cancel')}
          </Button>
        </form>
      )}

      <p
        role="status"
        className={status ? 'text-xs text-[var(--color-ink-soft)]' : 'sr-only'}
      >
        {status &&
          t(`filterPresets.result.${status.result}`, {
            name: status.name,
            max: MAX_PRESETS,
          })}
      </p>
    </div>
  );
}
