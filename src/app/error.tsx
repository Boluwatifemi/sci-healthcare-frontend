'use client';

import Link from 'next/link';
import { useEffect } from 'react';

import { ErrorReportLink } from '@/components/ErrorReportLink';
import { Button, Card } from '@/components/ui';
import { useLocaleContext } from '@/i18n/LocaleContext';
import { isChunkLoadError } from '@/lib/chunk-error';
import { recordClientError } from '@/lib/diagnostics';

/**
 * Route error boundary. Next renders this in place of the page when a
 * segment below the root layout throws, keeping the header and footer so a
 * reader can navigate away. Crashes above the layout (the layout itself)
 * still fall through to `global-error.tsx`.
 *
 * A page whose code could not be downloaded gets its own message (#511):
 * `reset` would replay the same failed download, so it offers a reload.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // Kept (scrubbed) for the diagnostics support bundle (#500).
  useEffect(() => {
    recordClientError(error);
  }, [error]);

  const { t } = useLocaleContext();
  const notDownloaded = isChunkLoadError(error);

  return (
    <div className="mx-auto max-w-xl">
      <Card className="space-y-4 p-6">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight">
            {notDownloaded
              ? t('resilience.chunkTitle')
              : 'Something went wrong'}
          </h1>
          <p className="text-sm leading-relaxed text-[var(--color-ink-soft)]">
            {notDownloaded
              ? t('resilience.chunkBody')
              : 'This page could not be shown. Your wallet was not asked to sign anything, so no transaction was submitted.'}
          </p>
        </div>

        {error.digest && (
          <p className="mono text-xs text-[var(--color-ink-soft)]">
            Reference: {error.digest}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-4">
          {notDownloaded ? (
            <Button onClick={() => window.location.reload()}>
              {t('resilience.reload')}
            </Button>
          ) : (
            <Button onClick={() => reset()}>Try again</Button>
          )}
          <ErrorReportLink digest={error.digest} />
          <Link
            href="/"
            className="text-sm font-medium text-[var(--color-brand)] underline underline-offset-2 hover:opacity-80"
          >
            Back to clinics
          </Link>
          <Link
            href="/diagnostics"
            className="text-sm font-medium text-[var(--color-brand)] underline underline-offset-2 hover:opacity-80"
          >
            Copy details for support
          </Link>
        </div>
      </Card>
    </div>
  );
}
