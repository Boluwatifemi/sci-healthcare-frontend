import { config } from './config';
import { scrubSentryEvent } from './error-reporting';

/**
 * Loads the Sentry SDK on demand.
 *
 * The SDK is one of the largest dependencies on every page, so it is
 * downloaded after hydration, and only when NEXT_PUBLIC_SENTRY_DSN is set.
 * Import it from here, never from `@sentry/browser` directly: one static
 * import puts it back into every route's first load.
 */

type SentrySdk = typeof import('./sentry-sdk');
type CaptureContext = Parameters<SentrySdk['captureException']>[1];

let sdk: Promise<SentrySdk> | null = null;
let stopEarlyCapture: (() => void) | null = null;

function loadSdk(): Promise<SentrySdk> {
  sdk ??= import('./sentry-sdk')
    .then((Sentry) => {
      Sentry.init({
        dsn: config.sentryDsn,
        environment: config.network,
        tracesSampleRate: 0,
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
        beforeSend: scrubSentryEvent,
      });
      // Sentry's own global handlers are in place from here on.
      stopEarlyCapture?.();
      stopEarlyCapture = null;
      return Sentry;
    })
    .catch((cause: unknown) => {
      // Let the next report retry a download that failed.
      sdk = null;
      throw cause;
    });
  return sdk;
}

/** Reports a caught error; a no-op unless error reporting is configured. */
export function reportError(error: unknown, context?: CaptureContext): void {
  if (!config.flags.errorReporting) return;
  loadSdk()
    .then((Sentry) => Sentry.captureException(error, context))
    // A failed report must not become another uncaught error.
    .catch(() => undefined);
}

/**
 * Starts reporting uncaught errors. Until the SDK has arrived they are held
 * by `reportError`, so one thrown during the download is not lost.
 */
export function startErrorReporting(): void {
  if (!config.flags.errorReporting || sdk || stopEarlyCapture) return;
  const onError = (event: ErrorEvent) =>
    reportError(event.error ?? event.message);
  const onRejection = (event: PromiseRejectionEvent) =>
    reportError(event.reason);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  stopEarlyCapture = () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
  loadSdk().catch(() => undefined);
}
