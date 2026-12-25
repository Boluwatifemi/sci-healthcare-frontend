'use client';

import { useEffect } from 'react';

import { startErrorReporting } from '@/lib/sentry';

/**
 * Error reporting (Sentry).
 *
 * Rendered unconditionally; the SDK is downloaded and initialised only
 * when NEXT_PUBLIC_SENTRY_DSN is set (see src/lib/sentry.ts). Every report passes through
 * `scrubSentryEvent`, which redacts beneficiary references, secret material
 * and Stellar addresses before anything leaves the browser. Tracing and
 * session replay stay off: error reports only, no behaviour recording.
 */

export function ErrorReporter() {
  useEffect(() => startErrorReporting(), []);
  return null;
}
