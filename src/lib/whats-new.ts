import { getStorageItem, setStorageItem, STORAGE_KEYS } from './storage';

/**
 * Release notes for the people using the app (#506).
 *
 * The update prompt (#326) says a new version is ready; this says what is in
 * it. `CHANGELOG.md` is written for contributors, so this list is kept
 * separately: add an entry when a release changes something a visitor would
 * notice, and skip it otherwise. A release without an entry shows nothing.
 *
 * To add one, put it first in `WHATS_NEW` and add its text to every catalogue
 * in `src/messages` under `whatsNew.items` (see docs/i18n.md). Keep it to a
 * few short lines.
 */
export type WhatsNewEntry = {
  /**
   * The release date, `YYYY-MM-DD`, with `-2`, `-3`… for another entry on the
   * same day. Compared as text to decide what is new, so never edit one that
   * has shipped.
   */
  id: string;
  /** Keys under `whatsNew.items` in the message catalogues. */
  items: readonly string[];
};

/** Newest first. */
export const WHATS_NEW: readonly WhatsNewEntry[] = [
  {
    id: '2026-12-16',
    items: ['voucherImage', 'deviceKeys'],
  },
];

/** A visitor who skipped several releases gets the latest few, not a wall. */
export const MAX_ITEMS = 5;

/**
 * The items to show someone whose last seen entry is `lastSeen`.
 *
 * With nothing recorded, `returning` tells a first visit (nothing is "new" to
 * someone who has never used the app) from a browser that ran a version from
 * before this list existed, which gets the latest entry.
 */
export function unseenItems(
  entries: readonly WhatsNewEntry[],
  lastSeen: string | null,
  returning: boolean,
): string[] {
  const unseen =
    lastSeen === null
      ? entries.slice(0, returning ? 1 : 0)
      : entries.filter((entry) => entry.id > lastSeen);
  return unseen.flatMap((entry) => entry.items).slice(0, MAX_ITEMS);
}

/**
 * Whether an earlier version of the app already ran here. Every version
 * installs the offline worker (#74), which controls the page from the second
 * load on, so a controlled page is a returning browser. This must be read
 * before a first visit's worker takes over, i.e. during the first render.
 */
function isReturningBrowser(): boolean {
  return Boolean(globalThis.navigator?.serviceWorker?.controller);
}

const NOTHING: readonly string[] = [];
const listeners = new Set<() => void>();
/** Decided once per page load; null until then. */
let current: readonly string[] | null = null;

export const whatsNew = {
  subscribe(onChange: () => void): () => void {
    listeners.add(onChange);
    return () => listeners.delete(onChange);
  },

  /** Items to show on this page load. Stable until dismissed. */
  snapshot(): readonly string[] {
    current ??= unseenItems(
      WHATS_NEW,
      getStorageItem(STORAGE_KEYS.WHATS_NEW_SEEN),
      isReturningBrowser(),
    );
    return current;
  },

  serverSnapshot(): readonly string[] {
    return NOTHING;
  },

  /**
   * Records that everything up to the latest entry has been shown. Called as
   * the panel appears rather than when it is closed, so it is shown once even
   * if the visitor leaves without dismissing it.
   */
  markSeen(): void {
    const latest = WHATS_NEW[0]?.id;
    const seen = getStorageItem(STORAGE_KEYS.WHATS_NEW_SEEN);
    // An older tab must not move the marker backwards.
    if (latest && (seen === null || seen < latest)) {
      setStorageItem(STORAGE_KEYS.WHATS_NEW_SEEN, latest);
    }
  },

  dismiss(): void {
    current = NOTHING;
    for (const listener of listeners) listener();
  },
};
