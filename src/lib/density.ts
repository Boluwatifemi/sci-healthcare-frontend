'use client';

import { useSyncExternalStore } from 'react';

import { getStorageItem, removeStorageItem, setStorageItem, STORAGE_KEYS } from './storage';

/**
 * Layout density (#502).
 *
 * List and table spacing was fixed, which suits a phone held by a funder
 * but wastes a clinic desk monitor showing a long inbox. One setting,
 * remembered per browser, picks between:
 *
 * - `comfortable` — the default and the layout as it always was;
 * - `compact` — tighter table cells, list rows and gaps between rows.
 *
 * Density is a single `data-density` attribute on `<html>`, so the spacing
 * rules live in one block of `globals.css` and every list or table picks
 * them up the same way, instead of each component switching class names.
 * It never shrinks a tap target: the 44px `min-h-11` rows keep their height.
 *
 * Stored as `'compact'`/absent, mirroring the theme (#10): the pre-paint
 * script in `public/density-init.js` applies the stored choice before the
 * first frame, so a compact desk does not jump on every page load.
 */

const STORAGE_KEY = STORAGE_KEYS.DENSITY;
const CHANGE_EVENT = 'sci-density-change';

export const DENSITIES = ['comfortable', 'compact'] as const;
export type Density = (typeof DENSITIES)[number];
export const DEFAULT_DENSITY: Density = 'comfortable';

/** Any stored value other than `compact` reads as the default. */
export function parseDensity(raw: string | null | undefined): Density {
  return raw === 'compact' ? 'compact' : DEFAULT_DENSITY;
}

/** The stored density, or the default during SSR or without storage. */
export function getDensity(): Density {
  if (typeof window === 'undefined') return DEFAULT_DENSITY;
  return parseDensity(getStorageItem(STORAGE_KEY));
}

/** Reflects a density on `<html>`, where the CSS rules look for it. */
export function applyDensity(density: Density): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.density = density;
}

/** Persist the choice, apply it, and tell every subscriber in this tab. */
export function setDensity(density: Density): void {
  if (typeof window === 'undefined') return;
  if (density === 'compact') {
    setStorageItem(STORAGE_KEY, 'compact');
  } else {
    // The default is the absence of a choice, so clearing site data and
    // choosing "comfortable" end in the same state.
    removeStorageItem(STORAGE_KEY);
  }
  applyDensity(density);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  // A second tab changing the setting applies here too.
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/**
 * The density as React state: the default during SSR and on the first
 * client render (the server cannot read storage), then the stored value.
 */
export function useDensity(): Density {
  return useSyncExternalStore(subscribe, getDensity, () => DEFAULT_DENSITY);
}

/**
 * Runs in the layout before first paint: mirrors `getDensity` without React.
 *
 * Served as the static file `public/density-init.js` for the same reason as
 * the theme script (#147): an inline script rendered by React goes through
 * `innerHTML`, a Trusted Types sink. `density.test.ts` asserts the file and
 * this string are identical so the two cannot drift apart.
 */
export const DENSITY_INIT_SCRIPT = `try{if(localStorage.getItem('${STORAGE_KEY}')==='compact')document.documentElement.dataset.density='compact';}catch{}`;
