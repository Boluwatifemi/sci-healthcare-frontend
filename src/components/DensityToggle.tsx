'use client';

import { useEffect } from 'react';

import { useLocaleContext } from '@/i18n/LocaleContext';
import { applyDensity, DENSITIES, setDensity, useDensity } from '@/lib/density';

/**
 * Display setting for list and table spacing (#502).
 *
 * Two options, so a native radio group: arrow keys move between them and a
 * screen reader announces "Compact, 2 of 2, selected" without any ARIA of
 * our own. Lives in the footer with the other per-browser settings
 * (language, analytics) rather than the header, which already has to fit
 * its controls into a 360px row.
 */
export function DensityToggle() {
  const { t } = useLocaleContext();
  const density = useDensity();

  // `setDensity` applies its own change; this keeps <html> in step when
  // another tab changes the setting and this tab only hears the storage event.
  useEffect(() => {
    applyDensity(density);
  }, [density]);

  return (
    <fieldset className="inline-flex items-center gap-0.5 rounded-full border border-[var(--color-line)] bg-[var(--color-canvas)] p-0.5">
      <legend className="sr-only">{t('density.label')}</legend>
      {DENSITIES.map((option) => (
        <label
          key={option}
          title={t(`density.${option}Hint`)}
          className={`inline-flex max-sm:min-h-11 cursor-pointer items-center rounded-full px-2.5 py-0.5 text-xs font-medium transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--color-brand)] ${
            density === option
              ? 'bg-[var(--color-brand)] text-[var(--color-brand-text)]'
              : 'text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]'
          }`}
        >
          <input
            type="radio"
            name="sci-density"
            value={option}
            checked={density === option}
            onChange={() => setDensity(option)}
            className="sr-only"
          />
          {t(`density.${option}`)}
        </label>
      ))}
    </fieldset>
  );
}
