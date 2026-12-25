'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';

import { useLocaleContext } from '@/i18n/LocaleContext';
import {
  helpHref,
  troubleshootingTopic,
  type TroubleshootingTopic,
} from '@/lib/troubleshooting';

/**
 * "How to fix this" link to the help section for an error (#497).
 *
 * Pass a `topic` when the caller knows the problem, or an `error` to have it
 * recognised; renders nothing when no section applies, so it can be placed
 * after any error message unconditionally.
 */
export function HelpLink({
  topic,
  error,
  className = 'font-medium underline underline-offset-2 hover:opacity-80',
}: {
  topic?: TroubleshootingTopic | null;
  error?: unknown;
  className?: string;
}) {
  const { t } = useLocaleContext();
  const resolved =
    topic ?? (error !== undefined ? troubleshootingTopic(error) : null);
  if (!resolved) return null;
  return (
    <Link href={helpHref(resolved)} className={className}>
      {t('common.howToFix')}
    </Link>
  );
}

/**
 * An error message followed by its help link, for toasts and other places
 * that take a single node.
 */
export function withHelpLink(message: string): ReactNode {
  if (!troubleshootingTopic(message)) return message;
  return (
    <>
      {message} <HelpLink error={message} />
    </>
  );
}
