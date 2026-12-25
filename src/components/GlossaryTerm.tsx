'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { glossaryMessages } from '@/i18n/glossary-messages';
import { useFeatureLocale } from '@/i18n/LocaleContext';
import {
  glossaryDefinitionKey,
  glossaryTermKey,
  type GlossaryTermId,
} from '@/lib/glossary';

/**
 * An inline protocol term with its definition (#496).
 *
 * The term is a button so keyboard and touch users reach it as easily as a
 * mouse does: the definition shows on hover, on focus and on tap, and Escape
 * hides it without moving focus (WCAG 1.4.13). The tooltip is always in the
 * DOM and wired with `aria-describedby`, so a screen reader announces the
 * definition when the term is focused whether or not it is visible.
 *
 * The text comes from the glossary catalogue (`src/lib/glossary.ts`), so a
 * translation changes every tooltip at once. `children` overrides only the
 * visible term, for a sentence that inflects it ("escrowed", "Escrow").
 */
export function GlossaryTerm({
  term,
  children,
}: {
  term: GlossaryTermId;
  children?: ReactNode;
}) {
  const { t } = useFeatureLocale(glossaryMessages);
  const tooltipId = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const open = (hovered || focused || pinned) && !dismissed;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setDismissed(true);
      setPinned(false);
    };
    // A tap elsewhere closes a definition opened by tapping the term.
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setPinned(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  // Escape lasts until the pointer or focus next arrives.
  const arrive = () => setDismissed(false);

  return (
    <span
      ref={rootRef}
      className="relative inline-block"
      onMouseEnter={() => {
        arrive();
        setHovered(true);
      }}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        aria-describedby={tooltipId}
        aria-expanded={open}
        onFocus={() => {
          arrive();
          setFocused(true);
        }}
        onBlur={() => {
          setFocused(false);
          setPinned(false);
        }}
        onClick={() => {
          arrive();
          setPinned((value) => !value);
        }}
        className="cursor-help rounded-sm [text-transform:inherit] text-inherit underline decoration-dotted decoration-1 underline-offset-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand)]"
      >
        {children ?? t(glossaryTermKey(term))}
      </button>
      <span
        role="tooltip"
        id={tooltipId}
        hidden={!open}
        className="absolute start-0 top-full z-40 mt-1 block w-64 max-w-[80vw] rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] p-3 text-start text-xs leading-relaxed font-normal tracking-normal text-[var(--color-ink)] normal-case shadow-lg"
      >
        <span className="block font-semibold">{t(glossaryTermKey(term))}</span>
        <span className="mt-1 block text-[var(--color-ink-soft)]">
          {t(glossaryDefinitionKey(term))}
        </span>
      </span>
    </span>
  );
}
