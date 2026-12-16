import { normalizePath } from './analytics';
import { scrubString } from './error-reporting';
import {
  getSessionItem,
  removeSessionItem,
  setSessionItem,
  STORAGE_KEYS,
} from './storage';

/**
 * The support bundle behind `/diagnostics` (#500).
 *
 * Support kept asking for the same scattered details — which build, which
 * network, which wallet, what went wrong — so the diagnostics page collects
 * them into one block that copies in one click.
 *
 * The bundle is built from an explicit allowlist, not by dumping state:
 *
 * - **In:** app version and commit, network name and passphrase, the API and
 *   RPC *origins* (never a path or query), the wallet's *type* and whether
 *   one is connected, the build's feature flags, a few browser facts
 *   (language, online, installed, viewport, user agent), and the last few
 *   client error messages.
 * - **Never in:** a wallet address, a secret key, a patient identifier or
 *   key, a beneficiary reference, a voucher id, an amount, a saved patient,
 *   a staff note, or anything typed into a form. None of those is an input
 *   to `buildSupportBundle`, so there is no field to leak them through.
 *
 * Error messages are the one free-text input, so they are scrubbed twice:
 * when recorded, and again as the whole bundle is formatted. The scrubber
 * removes 64-hex digests, Stellar public and secret keys, sensitive query
 * parameters, and any long token-shaped run (XDR, signatures, keys).
 */

/** Client errors kept per tab; the oldest is dropped first. */
export const MAX_CLIENT_ERRORS = 10;

/** Longest error message kept; the rest is cut. */
export const MAX_ERROR_MESSAGE_LENGTH = 300;

const STELLAR_SECRET = /\bS[A-Z2-7]{55}\b/g;
const STELLAR_MUXED = /\bM[A-Z2-7]{68}\b/g;
/** Base64/base32/hex-shaped runs long enough to be a key, signature or XDR. */
const LONG_TOKEN = /[A-Za-z0-9+/_=-]{40,}/g;

/** Removes anything key- or reference-shaped from free text. */
export function scrubDiagnosticText(input: string): string {
  return scrubString(input)
    .replace(STELLAR_SECRET, '[redacted]')
    .replace(STELLAR_MUXED, '[redacted]')
    .replace(LONG_TOKEN, '[redacted]');
}

export type ClientErrorEntry = {
  /** ISO time the error was seen. */
  at: string;
  /** Normalized route (`/vouchers/[id]`, never the real id). */
  route: string;
  /** Scrubbed, single-line, length-capped message. */
  message: string;
};

/** A thrown value as one short, scrubbed line. */
export function sanitizeErrorMessage(error: unknown): string {
  let text: string;
  if (error instanceof Error) {
    text = error.name && error.name !== 'Error'
      ? `${error.name}: ${error.message}`
      : error.message;
  } else if (typeof error === 'string') {
    text = error;
  } else {
    try {
      text = JSON.stringify(error) ?? String(error);
    } catch {
      text = String(error);
    }
  }
  const line = scrubDiagnosticText(text.replace(/\s+/g, ' ').trim());
  if (line.length <= MAX_ERROR_MESSAGE_LENGTH) return line || 'Unknown error';
  return `${line.slice(0, MAX_ERROR_MESSAGE_LENGTH - 1)}…`;
}

export function parseClientErrors(raw: string | null): ClientErrorEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is ClientErrorEntry =>
          entry !== null &&
          typeof entry === 'object' &&
          typeof (entry as ClientErrorEntry).at === 'string' &&
          typeof (entry as ClientErrorEntry).route === 'string' &&
          typeof (entry as ClientErrorEntry).message === 'string',
      )
      .slice(-MAX_CLIENT_ERRORS);
  } catch {
    return [];
  }
}

/** Appends an entry, keeping the most recent `limit`. Returns a new list. */
export function appendClientError(
  entries: readonly ClientErrorEntry[],
  entry: ClientErrorEntry,
  limit = MAX_CLIENT_ERRORS,
): ClientErrorEntry[] {
  return [...entries, entry].slice(-limit);
}

/** The errors recorded in this tab, oldest first. */
export function readClientErrors(): ClientErrorEntry[] {
  return parseClientErrors(getSessionItem(STORAGE_KEYS.CLIENT_ERRORS));
}

export function clearClientErrors(): void {
  removeSessionItem(STORAGE_KEYS.CLIENT_ERRORS);
}

/** Records an error for the support bundle. Never throws. */
export function recordClientError(
  error: unknown,
  pathname: string = typeof window !== 'undefined'
    ? window.location.pathname
    : '/',
  now: Date = new Date(),
): void {
  try {
    const entry: ClientErrorEntry = {
      at: now.toISOString(),
      route: normalizePath(pathname),
      message: sanitizeErrorMessage(error),
    };
    const next = appendClientError(readClientErrors(), entry);
    setSessionItem(STORAGE_KEYS.CLIENT_ERRORS, JSON.stringify(next));
  } catch {
    // Diagnostics must never become the error.
  }
}

/**
 * Records uncaught errors and unhandled rejections for this tab. Returns
 * the function that stops recording.
 */
export function installClientErrorLog(target: Window): () => void {
  const onError = (event: ErrorEvent) => {
    recordClientError(event.error ?? event.message);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    recordClientError(event.reason);
  };
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}

/** Origin only: a configured URL's path or query is not support's business. */
export function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return 'invalid';
  }
}

export type SupportBundleInput = {
  now: Date;
  app: { version: string | undefined; commit: string | undefined };
  network: { name: string; passphrase: string; apiUrl: string; rpcUrl: string };
  wallet: { connected: boolean; type: string | null };
  flags: Readonly<Record<string, boolean>>;
  environment: {
    locale: string;
    language: string;
    online: boolean;
    standalone: boolean;
    lowBandwidth: boolean;
    serviceWorker: boolean;
    viewport: string;
    userAgent: string;
  };
  recentErrors: readonly ClientErrorEntry[];
};

export type SupportBundle = {
  generatedAt: string;
  app: { version: string; commit: string };
  network: { name: string; passphrase: string; api: string; rpc: string };
  wallet: { connected: boolean; type: string };
  featureFlags: Record<string, boolean>;
  environment: SupportBundleInput['environment'];
  recentErrors: ClientErrorEntry[];
};

/** The bundle, from an allowlist of fields. */
export function buildSupportBundle(input: SupportBundleInput): SupportBundle {
  return {
    generatedAt: input.now.toISOString(),
    app: {
      version: input.app.version || 'unknown',
      commit: input.app.commit || 'unknown',
    },
    network: {
      name: input.network.name,
      passphrase: input.network.passphrase,
      api: originOf(input.network.apiUrl),
      rpc: originOf(input.network.rpcUrl),
    },
    wallet: {
      connected: input.wallet.connected,
      // The kind of wallet only — never its address.
      type: input.wallet.connected ? input.wallet.type || 'unknown' : 'none',
    },
    featureFlags: Object.fromEntries(
      Object.entries(input.flags)
        .filter(([, value]) => typeof value === 'boolean')
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
    environment: {
      ...input.environment,
      userAgent: input.environment.userAgent.slice(0, 300),
    },
    recentErrors: input.recentErrors.slice(-MAX_CLIENT_ERRORS).map((entry) => ({
      at: entry.at,
      route: normalizePath(entry.route),
      message: sanitizeErrorMessage(entry.message),
    })),
  };
}

/**
 * The text that is copied. Scrubbed once more as a whole, so even a field
 * added later without thought cannot carry a key or reference out.
 */
export function formatSupportBundle(bundle: SupportBundle): string {
  return scrubDiagnosticText(JSON.stringify(bundle, null, 2));
}
