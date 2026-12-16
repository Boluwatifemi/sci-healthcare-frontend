'use client';

import * as Sentry from '@sentry/browser';
import { useEffect } from 'react';

import { config } from '@/lib/config';
import { installClientErrorLog } from '@/lib/diagnostics';
import { scrubSentryEvent } from '@/lib/error-reporting';

/**
 * Error reporting (Sentry).
 *
 * Rendered unconditionally; the SDK initialises only when
 * NEXT_PUBLIC_SENTRY_DSN is set. Every report passes through
 * `scrubSentryEvent`, which redacts beneficiary references, secret material
 * and Stellar addresses before anything leaves the browser. Tracing and
 * session replay stay off: error reports only, no behaviour recording.
 *
 * Separately, and with or without a DSN, uncaught errors are kept in this
 * tab (scrubbed, last ten only) for the diagnostics support bundle (#500).
 * That log never leaves the browser unless the user copies it.
 */

let initialised = false;

export function ErrorReporter() {
  useEffect(() => installClientErrorLog(window), []);

  useEffect(() => {
    if (initialised || !config.flags.errorReporting) return;
    initialised = true;
    Sentry.init({
      dsn: config.sentryDsn,
      environment: config.network,
      tracesSampleRate: 0,
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: 0,
      beforeSend: scrubSentryEvent,
    });
  }, []);
  return null;
}
