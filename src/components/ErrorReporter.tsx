'use client';

import { useEffect } from 'react';

import { installClientErrorLog } from '@/lib/diagnostics';
import { startErrorReporting } from '@/lib/sentry';

/**
 * Error reporting (Sentry).
 *
 * Rendered unconditionally; the SDK is downloaded and initialised only
 * when NEXT_PUBLIC_SENTRY_DSN is set (see src/lib/sentry.ts). Every report passes through
 * `scrubSentryEvent`, which redacts beneficiary references, secret material
 * and Stellar addresses before anything leaves the browser. Tracing and
 * session replay stay off: error reports only, no behaviour recording.
 *
 * Separately, and with or without a DSN, uncaught errors are kept in this
 * tab (scrubbed, last ten only) for the diagnostics support bundle (#500).
 * That log never leaves the browser unless the user copies it.
 */

export function ErrorReporter() {
  useEffect(() => installClientErrorLog(window), []);
  useEffect(() => startErrorReporting(), []);
  return null;
}
