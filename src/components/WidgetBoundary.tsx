'use client';

import * as Sentry from '@sentry/browser';
import { Component, type ErrorInfo, type ReactNode } from 'react';

import { isChunkLoadError } from '@/lib/chunk-error';

import { Button } from './ui';

/**
 * Error boundary for one optional widget (#169): the clinic map, a stats
 * chart. When the widget throws, only its own box is replaced by a short
 * message, and the rest of the page keeps working — instead of the route's
 * `error.tsx` taking over the whole page.
 *
 * The error is reported through Sentry, which is a no-op unless error
 * reporting is configured, and passes the same `beforeSend` scrubber as
 * every other report (see ErrorReporter).
 *
 * A widget whose code could not be downloaded offers a reload instead of
 * "Try again" (#511): React keeps the failed import, so rendering it again
 * fails the same way without asking the network.
 */
export class WidgetBoundary extends Component<
  {
    /** What failed, in the fallback's words: "The map", "This chart". */
    label: string;
    children: ReactNode;
  },
  { failed: boolean; notDownloaded: boolean }
> {
  override state = { failed: false, notDownloaded: false };

  static getDerivedStateFromError(error: unknown) {
    return { failed: true, notDownloaded: isChunkLoadError(error) };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    Sentry.captureException(error, {
      tags: { widget: this.props.label },
      extra: { componentStack: info.componentStack },
    });
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const { notDownloaded } = this.state;
    return (
      <div
        role="alert"
        className="rounded-xl border border-dashed border-[var(--color-line)] px-6 py-8 text-center text-sm text-[var(--color-ink-soft)]"
      >
        <p>
          {this.props.label} could not be{' '}
          {notDownloaded ? 'downloaded' : 'shown'}. The rest of the page still
          works.
        </p>
        <Button
          variant="ghost"
          className="mt-3"
          onClick={() =>
            notDownloaded
              ? window.location.reload()
              : this.setState({ failed: false })
          }
        >
          {notDownloaded ? 'Reload the page' : 'Try again'}
        </Button>
      </div>
    );
  }
}
