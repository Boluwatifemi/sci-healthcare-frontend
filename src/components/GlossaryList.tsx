'use client';

import { glossaryMessages } from '@/i18n/glossary-messages';
import { useFeatureLocale } from '@/i18n/LocaleContext';
import {
  GLOSSARY_TERMS,
  glossaryAnchor,
  glossaryDefinitionKey,
  glossaryTermKey,
} from '@/lib/glossary';

/**
 * Every glossary term with its definition (#496), from the same catalogue
 * entries the inline tooltips read, so the page and the tooltips can never
 * disagree. Each entry has an anchor (`#glossary-escrow`) to link to.
 */
export function GlossaryList() {
  const { t } = useFeatureLocale(glossaryMessages);
  return (
    <section aria-labelledby="glossary" className="space-y-4">
      <div className="space-y-1">
        <h2 id="glossary" className="text-base font-semibold">
          {t('glossary.title')}
        </h2>
        <p className="text-sm text-[var(--color-ink-soft)]">
          {t('glossary.intro')}
        </p>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2">
        {GLOSSARY_TERMS.map((term) => (
          <div
            key={term}
            id={glossaryAnchor(term)}
            className="scroll-mt-20 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-4"
          >
            <dt className="text-sm font-semibold">
              {t(glossaryTermKey(term))}
            </dt>
            <dd className="mt-1 text-sm leading-relaxed text-[var(--color-ink-soft)]">
              {t(glossaryDefinitionKey(term))}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
