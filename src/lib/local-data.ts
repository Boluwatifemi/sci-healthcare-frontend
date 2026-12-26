import { getStorageItem, removeStorageItem, STORAGE_KEYS } from './storage';

/**
 * Export and clear for the shortcuts a visitor builds up on this device:
 * filter presets (#515), starred clinics and recently opened vouchers.
 *
 * Deliberately not everything in `STORAGE_REGISTRY`. Patient keys, passkey
 * wallets, queued claims and staff notes cannot be recreated once cleared, and
 * must not end up in a casual download; patients have their own backup on
 * `/my`.
 */
const SHORTCUTS = {
  filterPresets: STORAGE_KEYS.FILTER_PRESETS,
  favouriteClinics: STORAGE_KEYS.FAVOURITES,
  recentVouchers: STORAGE_KEYS.RECENT_VOUCHERS,
} as const;

function parse(raw: string | null): unknown {
  try {
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

/** The saved shortcuts as readable JSON. */
export function serialiseLocalData(exportedAt = new Date()): string {
  const data = Object.fromEntries(
    Object.entries(SHORTCUTS).map(([name, key]) => [
      name,
      parse(getStorageItem(key)),
    ]),
  );
  return JSON.stringify(
    { app: 'sci-healthcare', exportedAt: exportedAt.toISOString(), ...data },
    null,
    2,
  );
}

/** Removes the saved shortcuts; false when the browser blocks storage. */
export function clearLocalData(): boolean {
  const cleared = Object.values(SHORTCUTS).map((key) => removeStorageItem(key));
  // Every store listens for `storage` to follow other tabs; the browser does
  // not send it to the tab that made the change.
  window.dispatchEvent(new Event('storage'));
  return cleared.every(Boolean);
}
