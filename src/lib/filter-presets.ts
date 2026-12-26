import { useSyncExternalStore } from 'react';

import { getStorageItem, setStorageItem, STORAGE_KEYS } from './storage';

/**
 * Named, saved filter presets (#515).
 *
 * The directory and the voucher lists can be filtered, but the choice is gone
 * on the next visit. A preset keeps one combination under a name, on this
 * device only. Each list has its own scope, because their filters differ.
 */

/** Date, amount and service filters, shared by both voucher lists. */
export const ADVANCED_FILTER_KEYS = [
  'fromDate',
  'toDate',
  'minAmount',
  'maxAmount',
  'serviceCode',
] as const;

/** The filters each list understands; anything else is dropped. */
export const SCOPE_KEYS = {
  directory: ['q', 'country'],
  'my-vouchers': ['status', 'clinic', 'sort', ...ADVANCED_FILTER_KEYS],
  'clinic-desk': ['status', 'search', ...ADVANCED_FILTER_KEYS],
} as const;

export type PresetScope = keyof typeof SCOPE_KEYS;
export type PresetFilters = Readonly<Record<string, string>>;
export interface FilterPreset {
  name: string;
  filters: PresetFilters;
}

export const MAX_PRESETS = 20;
export const MAX_PRESET_NAME = 40;
export type SavePresetResult = 'saved' | 'updated' | 'full' | 'failed';

type Store = Partial<Record<PresetScope, FilterPreset[]>>;

/** Only this scope's filters, without the empty ones. */
export function cleanFilters(
  scope: PresetScope,
  filters: Readonly<Record<string, unknown>>,
): PresetFilters {
  const clean: Record<string, string> = {};
  for (const key of SCOPE_KEYS[scope]) {
    const value = filters[key];
    if (typeof value === 'string' && value.trim()) clean[key] = value.trim();
  }
  return clean;
}

export function sameFilters(a: PresetFilters, b: PresetFilters): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k])
  );
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Storage is user-editable, so every field is checked on the way in. */
export function parsePresets(raw: string | null): Store {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw ?? '{}');
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object') return {};

  const store: Store = {};
  for (const scope of Object.keys(SCOPE_KEYS) as PresetScope[]) {
    const list = (parsed as Record<string, unknown>)[scope];
    if (!Array.isArray(list)) continue;
    const presets: FilterPreset[] = [];
    for (const item of list as Partial<FilterPreset>[]) {
      if (typeof item?.name !== 'string' || !item.name.trim()) continue;
      if (!item.filters || typeof item.filters !== 'object') continue;
      const name = item.name.trim().slice(0, MAX_PRESET_NAME);
      const filters = cleanFilters(scope, item.filters);
      if (Object.keys(filters).length === 0) continue;
      if (presets.some((p) => sameName(p.name, name))) continue;
      presets.push({ name, filters });
    }
    store[scope] = presets.slice(0, MAX_PRESETS);
  }
  return store;
}

const CHANGE_EVENT = 'sci-filter-presets-change';
const EMPTY: readonly FilterPreset[] = [];

// Parsed once per stored value: useSyncExternalStore needs a stable snapshot.
let cachedRaw: string | null = null;
let cachedStore: Store = {};

function read(): Store {
  const raw = getStorageItem(STORAGE_KEYS.FILTER_PRESETS);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedStore = parsePresets(raw);
  }
  return cachedStore;
}

function write(scope: PresetScope, presets: FilterPreset[]): boolean {
  const ok = setStorageItem(
    STORAGE_KEYS.FILTER_PRESETS,
    JSON.stringify({ ...read(), [scope]: presets }),
  );
  if (ok) window.dispatchEvent(new Event(CHANGE_EVENT));
  return ok;
}

export function getPresets(scope: PresetScope): readonly FilterPreset[] {
  return read()[scope] ?? EMPTY;
}

/** Saves the filters under `name`, replacing a preset of the same name. */
export function savePreset(
  scope: PresetScope,
  name: string,
  filters: PresetFilters,
): SavePresetResult {
  const preset = {
    name: name.trim().slice(0, MAX_PRESET_NAME),
    filters: cleanFilters(scope, filters),
  };
  if (!preset.name || Object.keys(preset.filters).length === 0) return 'failed';

  const presets = getPresets(scope);
  const exists = presets.some((p) => sameName(p.name, preset.name));
  if (!exists && presets.length >= MAX_PRESETS) return 'full';
  const next = exists
    ? presets.map((p) => (sameName(p.name, preset.name) ? preset : p))
    : [...presets, preset];
  if (!write(scope, next)) return 'failed';
  return exists ? 'updated' : 'saved';
}

export function removePreset(scope: PresetScope, name: string): boolean {
  return write(
    scope,
    getPresets(scope).filter((p) => p.name !== name),
  );
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  // Another tab, or the local data controls clearing everything.
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function usePresets(scope: PresetScope): readonly FilterPreset[] {
  return useSyncExternalStore(
    subscribe,
    () => getPresets(scope),
    () => EMPTY,
  );
}
