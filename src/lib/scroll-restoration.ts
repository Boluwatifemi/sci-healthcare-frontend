import {
  getSessionItem,
  setSessionItem,
  STORAGE_KEYS,
} from './storage';

/**
 * Scroll position restoration on back and forward navigation (#498).
 *
 * The browser's own restoration runs the moment a history entry is
 * re-entered — before SWR has handed the list its rows, while the page is
 * still a skeleton a few hundred pixels tall. The offset is clamped to that
 * short page and the reader lands at the top of a list they had scrolled
 * deep into.
 *
 * So the app remembers each screen's offset itself (keyed by path and query,
 * in sessionStorage, so it is per tab and gone when the tab closes) and, on
 * a back or forward navigation only, waits for the page to grow tall enough
 * before scrolling to it. A push navigation still starts at the top, as
 * links should. `ScrollRestorer` owns the DOM side; the rules live here so
 * they are unit tested.
 */

/** Screens remembered per tab; the oldest is forgotten first. */
export const MAX_REMEMBERED_SCREENS = 50;

/** How long to wait for a page to grow tall enough before giving up. */
export const RESTORE_TIMEOUT_MS = 4000;

/**
 * Query parameters whose value could be patient material. The app never
 * writes these into a URL, but a key containing one is not stored even so:
 * such a screen is remembered by its path alone.
 */
const SENSITIVE_QUERY_PARAM =
  /(?:^|&)(?:beneficiaryRef|beneficiary_ref|secret|patientKey|reference|key|xdr)=/i;

/** The key a screen's offset is stored under: its path plus its query. */
export function scrollKey(pathname: string, search: string): string {
  const query = search.startsWith('?') ? search.slice(1) : search;
  if (!query || SENSITIVE_QUERY_PARAM.test(query)) return pathname;
  return `${pathname}?${query}`;
}

/** Reads the stored offsets, dropping anything that is not a valid entry. */
export function parseScrollPositions(raw: string | null): Map<string, number> {
  const positions = new Map<string, number>();
  if (!raw) return positions;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return positions;
    for (const entry of parsed) {
      if (
        Array.isArray(entry) &&
        typeof entry[0] === 'string' &&
        typeof entry[1] === 'number' &&
        Number.isFinite(entry[1]) &&
        entry[1] >= 0
      ) {
        positions.set(entry[0], Math.round(entry[1]));
      }
    }
  } catch {
    // A corrupt value is the same as no value.
  }
  return positions;
}

/**
 * Records one screen's offset, most recent last, keeping at most `limit`
 * screens. Returns a new map; the input is not changed.
 */
export function rememberScrollPosition(
  positions: ReadonlyMap<string, number>,
  key: string,
  y: number,
  limit = MAX_REMEMBERED_SCREENS,
): Map<string, number> {
  const next = new Map(positions);
  next.delete(key);
  next.set(key, Math.max(0, Math.round(Number.isFinite(y) ? y : 0)));
  while (next.size > limit) {
    const oldest = next.keys().next();
    if (oldest.done) break;
    next.delete(oldest.value);
  }
  return next;
}

export type RestoreStep = {
  /** Where to scroll this frame, or null to wait for the page to grow. */
  scrollTo: number | null;
  /** True once restoration is over, whether it reached the target or not. */
  done: boolean;
};

/**
 * One frame of restoration. Waits until the page can scroll as far as the
 * remembered offset, then goes there; on timeout it goes as far as the page
 * allows, which is still nearer the reader's place than the top.
 */
export function restoreStep({
  target,
  scrollable,
  elapsedMs,
  timeoutMs = RESTORE_TIMEOUT_MS,
}: {
  target: number;
  /** How far the document can currently scroll (scrollHeight - innerHeight). */
  scrollable: number;
  elapsedMs: number;
  timeoutMs?: number;
}): RestoreStep {
  if (scrollable >= target) return { scrollTo: target, done: true };
  if (elapsedMs >= timeoutMs) {
    return { scrollTo: Math.max(0, scrollable), done: true };
  }
  return { scrollTo: null, done: false };
}

/** The remembered offset for a screen, or null when there is none. */
export function readScrollPosition(key: string): number | null {
  const positions = parseScrollPositions(
    getSessionItem(STORAGE_KEYS.SCROLL_POSITIONS),
  );
  return positions.get(key) ?? null;
}

/** Remembers a screen's offset for this tab. */
export function saveScrollPosition(key: string, y: number): void {
  const positions = parseScrollPositions(
    getSessionItem(STORAGE_KEYS.SCROLL_POSITIONS),
  );
  if (positions.get(key) === Math.round(y)) return;
  const next = rememberScrollPosition(positions, key, y);
  setSessionItem(STORAGE_KEYS.SCROLL_POSITIONS, JSON.stringify([...next]));
}
