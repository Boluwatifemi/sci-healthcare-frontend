import { getStorageItem, setStorageItem, STORAGE_KEYS } from './storage';

/**
 * Returning to the last screen after a reload or relaunch (#499).
 *
 * The installed app always opens at its start URL (`/`, see `manifest.ts`),
 * and the offline shell is the `/` frame, so a relaunch or a reconnect drops
 * a clinic or funder back on the directory in the middle of what they were
 * doing. The app therefore remembers the last screen — its path and its view
 * filters, nothing else — and returns to it when it is safe to.
 *
 * What makes it safe:
 *
 * - **Only screens, never actions.** The path must be one of the app's own
 *   screens, and only view-state query parameters (search, filters, sort)
 *   survive. A signed envelope (`xdr`), a prefilled `amount`, a callback or
 *   anything else that could start a payment is dropped before it is ever
 *   stored. Restoring is a `router.replace` to that screen: nothing is
 *   simulated, signed or submitted.
 * - **No replay of a signature in flight.** A transaction that was signing
 *   or confirming when the page went away is not resumed — its state lived
 *   in memory and is gone. The flag stored with the screen only lets the
 *   app say so, and point to the wallet history so the user can see whether
 *   it went through before trying again.
 * - **Only on a relaunch.** A restore happens when the document opens on the
 *   start screen by reload, as an installed app, or offline (the shell), and
 *   never when someone deliberately opens `/` in a browser tab.
 * - **Recent only.** After 30 minutes the stored screen is ignored.
 */

/** How long a remembered screen stays eligible for a restore. */
export const LAST_SCREEN_TTL_MS = 30 * 60 * 1000;

/** The installed app's start URL, which is also the offline shell's route. */
export const START_SCREEN = '/';

export type LastScreen = {
  /** Path plus allowlisted query, e.g. `/my?status=Funded`. */
  path: string;
  /** When it was recorded, in ms since the epoch. */
  savedAt: number;
  /** A contract write was in flight when the page went away. */
  txPending: boolean;
};

/** The app's own screens that are worth returning to. */
const RESTORABLE_SCREENS: readonly RegExp[] = [
  /^\/$/,
  /^\/(services|stats|attesters|faq|how-it-works|status|privacy|governance|sponsor)$/,
  /^\/my$/,
  /^\/my\/transactions$/,
  /^\/clinic$/,
  /^\/attest$/,
  /^\/admin$/,
  /^\/clinics\/[A-Z0-9]{56}$/,
  /^\/vouchers\/[0-9]{1,20}$/,
];

/**
 * View state only: what a list shows and in which order. Anything not
 * listed here — `amount`, `xdr`, `callback`, `msg` and every future
 * parameter — is dropped.
 */
const VIEW_QUERY_KEYS = new Set([
  'q',
  'country',
  'status',
  'sort',
  'service',
  'clinic',
]);

/**
 * The storable form of a screen, or null when it is not one the app should
 * return to. `/` is storable (so going home on purpose replaces an older
 * screen) but it is never a restore target.
 */
export function screenPath(pathname: string, search: string): string | null {
  if (!RESTORABLE_SCREENS.some((pattern) => pattern.test(pathname))) {
    return null;
  }
  const params = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const [key, value] of params) {
    if (VIEW_QUERY_KEYS.has(key) && value.length <= 200) kept.append(key, value);
  }
  const query = kept.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** Re-validates a stored path (storage is user-writable) through `screenPath`. */
function sanitizeStoredPath(path: string): string | null {
  // Must be a same-origin absolute path: `//host` would be another origin.
  if (!path.startsWith('/') || path.startsWith('//')) return null;
  try {
    const url = new URL(path, 'https://app.invalid');
    if (url.origin !== 'https://app.invalid') return null;
    return screenPath(url.pathname, url.search);
  } catch {
    return null;
  }
}

export function parseLastScreen(raw: string | null): LastScreen | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LastScreen> | null;
    if (
      !parsed ||
      typeof parsed.path !== 'string' ||
      typeof parsed.savedAt !== 'number' ||
      !Number.isFinite(parsed.savedAt)
    ) {
      return null;
    }
    const path = sanitizeStoredPath(parsed.path);
    if (!path) return null;
    return { path, savedAt: parsed.savedAt, txPending: parsed.txPending === true };
  } catch {
    return null;
  }
}

/** True when the stored screen is recent enough to act on. */
export function isFresh(saved: LastScreen, now: number): boolean {
  const age = now - saved.savedAt;
  // A clock that moved backwards makes the age negative; allow a little skew.
  return age <= LAST_SCREEN_TTL_MS && age >= -60_000;
}

export type RestoreContext = {
  /** Where the document opened. */
  pathname: string;
  search: string;
  /** `PerformanceNavigationTiming.type`, or null when unknown. */
  navigationType: string | null;
  /** Running as the installed app (`display-mode: standalone`). */
  standalone: boolean;
  /** The document was opened without a network (the offline shell). */
  offline: boolean;
  /** A contract write is in flight right now. */
  transactionPending: boolean;
  saved: LastScreen | null;
  now: number;
};

/**
 * The screen to return to, or null to stay put. Pure, so every rule above
 * is unit tested.
 */
export function screenToRestore(context: RestoreContext): string | null {
  const { saved } = context;
  if (!saved) return null;
  // Opened anywhere but the bare start screen: the URL already says where
  // the user is, and it wins.
  if (context.pathname !== START_SCREEN || context.search.replace(/^\?/, '')) {
    return null;
  }
  // Never move the user while their wallet is busy.
  if (context.transactionPending) return null;
  if (!isFresh(saved, context.now)) return null;
  if (saved.path === START_SCREEN || saved.path.startsWith(`${START_SCREEN}?`)) {
    return null;
  }
  const relaunched =
    context.navigationType === 'reload' ||
    context.standalone ||
    context.offline;
  return relaunched ? saved.path : null;
}

/** The remembered screen, or null when there is none or it is unusable. */
export function readLastScreen(): LastScreen | null {
  return parseLastScreen(getStorageItem(STORAGE_KEYS.LAST_SCREEN));
}

/** Remembers a screen. Screens the app should not return to are ignored. */
export function recordLastScreen(
  pathname: string,
  search: string,
  options: { txPending?: boolean; now?: number } = {},
): void {
  const path = screenPath(pathname, search);
  if (!path) return;
  const entry: LastScreen = {
    path,
    savedAt: options.now ?? Date.now(),
    txPending: options.txPending === true,
  };
  setStorageItem(STORAGE_KEYS.LAST_SCREEN, JSON.stringify(entry));
}

/** Clears the in-flight flag once the user has been told about it. */
export function acknowledgeInterruptedTransaction(): void {
  const saved = readLastScreen();
  if (!saved?.txPending) return;
  setStorageItem(
    STORAGE_KEYS.LAST_SCREEN,
    JSON.stringify({ ...saved, txPending: false }),
  );
}
