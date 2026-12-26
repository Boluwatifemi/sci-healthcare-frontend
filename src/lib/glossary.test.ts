import { describe, expect, it } from 'vitest';

import { translate } from '@/i18n/translate';
import { locales } from '@/i18n/config';
import { glossaryMessages } from '@/i18n/glossary-messages';
import { helpMessages } from '@/i18n/help-messages';

import {
  GLOSSARY_TERMS,
  glossaryAnchor,
  glossaryDefinitionKey,
  glossaryTermKey,
  isGlossaryTerm,
} from './glossary';
import {
  topicMessageKey,
  TROUBLESHOOTING_STEP_COUNT,
  TROUBLESHOOTING_TOPICS,
} from './troubleshooting';

/**
 * The glossary (#496) and the help page (#497) read their copy from the
 * message catalogues by key. A key that resolves to nothing comes back as the
 * key itself, so these checks catch a term or a step added in code but never
 * written.
 */
describe('glossary catalogue', () => {
  it('has a term and a definition for every glossary entry, in every locale', () => {
    for (const locale of locales) {
      for (const term of GLOSSARY_TERMS) {
        for (const key of [
          glossaryTermKey(term),
          glossaryDefinitionKey(term),
        ]) {
          const text = translate(locale, key, undefined, glossaryMessages);
          expect(text, `${locale}: ${key}`).not.toBe(key);
          expect(text.trim().length, `${locale}: ${key}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('builds anchors and recognises ids', () => {
    expect(glossaryAnchor('disputeWindow')).toBe('glossary-disputeWindow');
    expect(isGlossaryTerm('escrow')).toBe(true);
    expect(isGlossaryTerm('nonsense')).toBe(false);
  });
});

describe('help catalogue', () => {
  it('has a title, a symptom and every step for each topic, in every locale', () => {
    for (const locale of locales) {
      for (const topic of TROUBLESHOOTING_TOPICS) {
        const base = `help.topics.${topicMessageKey(topic)}`;
        const keys = [
          `${base}.title`,
          `${base}.symptom`,
          ...Array.from(
            { length: TROUBLESHOOTING_STEP_COUNT[topic] },
            (_, i) => `${base}.steps.${i + 1}`,
          ),
        ];
        for (const key of keys) {
          expect(
            translate(locale, key, undefined, helpMessages),
            `${locale}: ${key}`,
          ).not.toBe(key);
        }
      }
    }
  });
});
