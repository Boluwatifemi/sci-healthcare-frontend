'use client';

import Link from 'next/link';

import { helpMessages } from '@/i18n/help-messages';
import { useFeatureLocale } from '@/i18n/LocaleContext';
import {
  topicMessageKey,
  TROUBLESHOOTING_STEP_COUNT,
  TROUBLESHOOTING_TOPICS,
  type TroubleshootingTopic,
} from '@/lib/troubleshooting';

/**
 * Help and troubleshooting (#497).
 *
 * One section per problem people actually hit — no wallet, not enough XLM,
 * a missing USDC trustline, a declined signature, the API being down — each
 * with what it looks like and what to do, in that order. Every section has a
 * stable anchor (`/help#low-xlm`) so error messages across the app can link
 * to the exact remedy (see `src/lib/troubleshooting.ts`); the linked section
 * is highlighted when it is the URL's target.
 */
export default function HelpPage() {
  const { t } = useFeatureLocale(helpMessages);

  return (
    <article className="mx-auto max-w-3xl space-y-8">
      <header className="space-y-3">
        <h1 className="text-3xl font-bold tracking-tight">{t('help.title')}</h1>
        <p className="text-base leading-relaxed text-[var(--color-ink-soft)]">
          {t('help.intro')}
        </p>
      </header>

      <nav
        aria-labelledby="help-contents"
        className="rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-4"
      >
        <h2 id="help-contents" className="text-sm font-semibold">
          {t('help.contents')}
        </h2>
        <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
          {TROUBLESHOOTING_TOPICS.map((topic) => (
            <li key={topic}>
              <a
                href={`#${topic}`}
                className="text-[var(--color-brand)] underline underline-offset-2 hover:opacity-80"
              >
                {t(`help.topics.${topicMessageKey(topic)}.title`)}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="space-y-4">
        {TROUBLESHOOTING_TOPICS.map((topic) => (
          <TopicSection key={topic} topic={topic} />
        ))}
      </div>

      <section className="space-y-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-5">
        <h2 className="text-base font-semibold">{t('help.stillStuckTitle')}</h2>
        <p className="text-sm leading-relaxed text-[var(--color-ink-soft)]">
          {t('help.stillStuckBody')}
        </p>
        <div className="flex flex-wrap gap-4 text-sm font-medium">
          <Link
            href="/status"
            className="text-[var(--color-brand)] underline underline-offset-2 hover:opacity-80"
          >
            {t('help.statusLink')}
          </Link>
          <Link
            href="/faq"
            className="text-[var(--color-brand)] underline underline-offset-2 hover:opacity-80"
          >
            {t('help.faqLink')}
          </Link>
          <Link
            href="/how-it-works"
            className="text-[var(--color-brand)] underline underline-offset-2 hover:opacity-80"
          >
            {t('help.howItWorksLink')}
          </Link>
        </div>
      </section>
    </article>
  );
}

function TopicSection({ topic }: { topic: TroubleshootingTopic }) {
  const { t } = useFeatureLocale(helpMessages);
  const key = `help.topics.${topicMessageKey(topic)}`;
  const steps = Array.from(
    { length: TROUBLESHOOTING_STEP_COUNT[topic] },
    (_, i) => t(`${key}.steps.${i + 1}`),
  );

  return (
    <section
      id={topic}
      aria-labelledby={`${topic}-title`}
      className="scroll-mt-20 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-5 target:border-[var(--color-brand)] target:ring-2 target:ring-[var(--color-brand)]"
    >
      <h2 id={`${topic}-title`} className="text-lg font-semibold">
        {t(`${key}.title`)}
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-[var(--color-ink-soft)]">
        <span className="font-medium text-[var(--color-ink)]">
          {t('help.symptomLabel')}
        </span>{' '}
        {t(`${key}.symptom`)}
      </p>
      <h3 className="mt-3 text-sm font-medium">{t('help.fixLabel')}</h3>
      <ol className="mt-1 list-decimal space-y-1 ps-5 text-sm leading-relaxed">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </section>
  );
}
